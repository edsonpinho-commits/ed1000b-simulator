import React, { useMemo, useRef, useState } from 'react';
import {
  ALL_ROWS,
  BB_COLS,
  BB_START_X,
  BOARDS,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  COL_PITCH,
  PANEL_JACKS,
  RAIL_HOLE_COLS,
  RAILS,
  TOP_ROWS,
  colToX,
  getElectricalGroup,
  getIcPinHoleId,
  getNodeCoords,
} from '../sim/boardLayout';
import { IC_CATALOG, getPowerPins } from '../sim/icCatalog';
import {
  IcType,
  LabControlsState,
  LogicLevel,
  PlacedIc,
  SimulationResult,
  Wire,
} from '../sim/types';
import { AnalogMeter } from './AnalogMeter';
import { SevenSegment } from './SevenSegment';

export type InteractionMode = 'wire' | 'place-ic' | 'erase';
export type WireStyle = 'free' | 'locked';

interface Ed1000bUnitProps {
  ics: PlacedIc[];
  wires: Wire[];
  controls: LabControlsState;
  sim: SimulationResult;
  mode: InteractionMode;
  wireStyle: WireStyle;
  placingIcType: IcType | null;
  activeWireColor: string;
  showPinouts: boolean;
  showLiveSignals: boolean;
  selectedIcId: string | null;
  selectedWireId: string | null;
  onAddWire: (from: string, to: string) => void;
  onDeleteWire: (id: string) => void;
  onSelectWire: (id: string | null) => void;
  onPlaceIc: (board: 0 | 1 | 2, startCol: number, type: IcType) => void;
  onDeleteIc: (id: string) => void;
  onSelectIc: (id: string | null) => void;
  onTogglePower: () => void;
  onToggleSwitch: (idx: number) => void;
  onSetPulser: (pressed: boolean) => void;
  onSetMomentary: (pressed: boolean) => void;
  onToggleCommonMode: (side: 'left' | 'right') => void;
  onChangePot: (which: '10k' | '500k', value: number) => void;
  onHoverNode: (nodeId: string | null, icPinInfo?: string | null) => void;
}

function hashSeed(idSeed: string): number {
  let hash = 0;
  for (let i = 0; i < idSeed.length; i++) {
    hash = (hash * 31 + idSeed.charCodeAt(i)) & 0xffff;
  }
  return hash;
}

// All breadboard & rail hole Y-rows so locked wires always route cleanly through the gaps between rows
const ALL_HOLE_YS: number[] = [
  ...RAILS.flatMap((r) => [r.vccY, r.gndY]),
  ...BOARDS.flatMap((b) => ALL_ROWS.map((row) => b.rowY[row])),
];

// Wide open horizontal corridors between breadboards/rails (zero holes!)
const OPEN_CORRIDOR_YS = [143, 182, 318, 351, 486, 519, 662];

const BB_MIN_X = BB_START_X - 4;
const BB_MAX_X = colToX(BB_COLS) + 4;
const BB_MIN_Y = 148;
const BB_MAX_Y = 656;

function isInsideBbX(x: number): boolean {
  return x >= BB_MIN_X && x <= BB_MAX_X;
}

function isInsideBbY(y: number): boolean {
  return y >= BB_MIN_Y && y <= BB_MAX_Y;
}

/** Snaps any X inside the breadboard matrix to the exact vertical gap between two columns */
function snapToVerticalAlley(x: number, preferDir: number): number {
  if (!isInsideBbX(x)) return x;
  const colFloat = (x - BB_START_X) / COL_PITCH;
  const alleyIdx = preferDir >= 0 ? Math.floor(colFloat) + 0.5 : Math.ceil(colFloat) - 0.5;
  const clamped = Math.max(-0.5, Math.min(BB_COLS - 0.5, alleyIdx));
  return BB_START_X + clamped * COL_PITCH;
}

/** Snaps any Y inside the breadboard matrix to a hole-free horizontal alley between rows */
function snapToHorizontalAlley(y: number, preferDir: number): number {
  if (!isInsideBbY(y)) return y;
  // Check if y is already at least 4.8px away from every hole row
  const hitsHole = ALL_HOLE_YS.some((hy) => Math.abs(hy - y) < 4.8);
  if (!hitsHole) return y;

  // Find nearest hole row and step cleanly into the 6px gap above or below it
  let nearest = ALL_HOLE_YS[0];
  let bestD = Math.abs(nearest - y);
  for (const hy of ALL_HOLE_YS) {
    const d = Math.abs(hy - y);
    if (d < bestD) {
      bestD = d;
      nearest = hy;
    }
  }
  const candidate = nearest + (preferDir >= 0 ? 6 : -6);
  if (!ALL_HOLE_YS.some((hy) => Math.abs(hy - candidate) < 4.5)) {
    return candidate;
  }
  return nearest + (preferDir >= 0 ? -6 : 6);
}

/** Builds a crisp SVG path with rounded 90-degree corners from orthogonal waypoints */
function buildRoundedOrthogonalPath(rawPts: Array<{ x: number; y: number }>, radius = 4): string {
  // 1. Remove duplicate consecutive points
  const dedup: Array<{ x: number; y: number }> = [];
  for (const p of rawPts) {
    const last = dedup[dedup.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 0.5) {
      dedup.push(p);
    }
  }
  if (dedup.length < 2) return '';

  // 2. Collapse collinear intermediate points
  const pts: Array<{ x: number; y: number }> = [dedup[0]];
  for (let i = 1; i < dedup.length - 1; i++) {
    const a = pts[pts.length - 1];
    const b = dedup[i];
    const c = dedup[i + 1];
    const sameX = Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - c.x) < 0.5;
    const sameY = Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - c.y) < 0.5;
    if (!sameX && !sameY) {
      pts.push(b);
    }
  }
  pts.push(dedup[dedup.length - 1]);

  if (pts.length === 2) {
    return `M ${pts[0].x} ${pts[0].y} L ${pts[1].x} ${pts[1].y}`;
  }

  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const next = pts[i + 1];
    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const d1 = Math.hypot(v1x, v1y);
    const d2 = Math.hypot(v2x, v2y);
    const r = Math.min(radius, d1 * 0.45, d2 * 0.45);
    const pInX = curr.x - (v1x / d1) * r;
    const pInY = curr.y - (v1y / d1) * r;
    const pOutX = curr.x + (v2x / d2) * r;
    const pOutY = curr.y + (v2y / d2) * r;
    d += ` L ${pInX} ${pInY} Q ${curr.x} ${curr.y} ${pOutX} ${pOutY}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

function makeLockedWirePath(x1: number, y1: number, x2: number, y2: number, idSeed: string): string {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const hash = hashSeed(idSeed);
  const dirX = dx >= 0 ? 1 : -1;
  const dirY = dy >= 0 ? 1 : -1;

  // Case 1: Same column (vertical jumper) -> step into adjacent vertical alley between holes
  if (Math.abs(dx) < 3) {
    const side = hash % 2 === 0 ? 1 : -1;
    const vx = isInsideBbX(x1) ? snapToVerticalAlley(x1, side) : x1;
    return buildRoundedOrthogonalPath([
      { x: x1, y: y1 },
      { x: vx, y: y1 },
      { x: vx, y: y2 },
      { x: x2, y: y2 },
    ]);
  }

  // Case 2: Same row (horizontal jumper) -> step into adjacent horizontal alley between rows
  if (Math.abs(dy) < 3) {
    const side = hash % 2 === 0 ? -1 : 1;
    const hy = isInsideBbY(y1) ? snapToHorizontalAlley(y1, side) : y1;
    return buildRoundedOrthogonalPath([
      { x: x1, y: y1 },
      { x: x1, y: hy },
      { x: x2, y: hy },
      { x: x2, y: y2 },
    ]);
  }

  // Case 3: General orthogonal route through vertical & horizontal between-hole alleys
  const vx1 = isInsideBbX(x1) ? snapToVerticalAlley(x1, dirX) : x1;
  const vx2 = isInsideBbX(x2) ? snapToVerticalAlley(x2, -dirX) : x2;

  // Pick the cleanest horizontal corridor between y1 and y2 (preferring open gaps between boards!)
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  const corridorsBetween = OPEN_CORRIDOR_YS.filter((cy) => cy > minY + 4 && cy < maxY - 4);

  let hy: number;
  if (corridorsBetween.length > 0) {
    // Choose corridor nearest to midpoint, with slight deterministic lane offset so parallel wires stay legible
    const midY = (y1 + y2) / 2;
    let bestC = corridorsBetween[0];
    for (const c of corridorsBetween) {
      if (Math.abs(c - midY) < Math.abs(bestC - midY)) bestC = c;
    }
    const laneJitter = ((hash % 3) - 1) * 1.4;
    hy = bestC + laneJitter;
  } else {
    // Both endpoints are within the same board half -> snap midpoint cleanly between hole rows
    hy = snapToHorizontalAlley((y1 + y2) / 2, dirY);
  }

  // For panel jacks outside left/right of the breadboard, route cleanly around the breadboard border
  const p1OutsideX = !isInsideBbX(x1);
  const p2OutsideX = !isInsideBbX(x2);

  if (p1OutsideX && !p2OutsideX) {
    const edgeX = x1 < BB_MIN_X ? 225 + (hash % 3) * 2.5 : 1111 - (hash % 3) * 2.5;
    const targetHy = snapToHorizontalAlley(y2, -dirY);
    return buildRoundedOrthogonalPath([
      { x: x1, y: y1 },
      { x: edgeX, y: y1 },
      { x: edgeX, y: targetHy },
      { x: vx2, y: targetHy },
      { x: vx2, y: y2 },
      { x: x2, y: y2 },
    ]);
  }

  if (!p1OutsideX && p2OutsideX) {
    const edgeX = x2 < BB_MIN_X ? 225 + (hash % 3) * 2.5 : 1111 - (hash % 3) * 2.5;
    const startHy = snapToHorizontalAlley(y1, dirY);
    return buildRoundedOrthogonalPath([
      { x: x1, y: y1 },
      { x: vx1, y: y1 },
      { x: vx1, y: startHy },
      { x: edgeX, y: startHy },
      { x: edgeX, y: y2 },
      { x: x2, y: y2 },
    ]);
  }

  // Standard breadboard-to-breadboard or top/bottom-jack-to-breadboard orthogonal path
  return buildRoundedOrthogonalPath([
    { x: x1, y: y1 },
    { x: vx1, y: y1 },
    { x: vx1, y: hy },
    { x: vx2, y: hy },
    { x: vx2, y: y2 },
    { x: x2, y: y2 },
  ]);
}

function makeWirePath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  idSeed: string,
  wireStyle: WireStyle
): string {
  if (wireStyle === 'locked') {
    return makeLockedWirePath(x1, y1, x2, y2, idSeed);
  }

  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  const hash = hashSeed(idSeed) & 0xff;
  const jitter = ((hash % 15) - 7) * 0.9;

  // For nearly vertical wires, bow slightly horizontally so they arc naturally like real jumpers
  if (Math.abs(dx) < 8) {
    const bowX = (hash % 2 === 0 ? 1 : -1) * Math.min(18, Math.max(7, dist * 0.18));
    const cx1 = x1 + bowX;
    const cy1 = y1 + dy * 0.3;
    const cx2 = x2 + bowX;
    const cy2 = y1 + dy * 0.7;
    return `M ${x1} ${y1} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${x2} ${y2}`;
  }

  const lift = Math.min(54, Math.max(12, dist * 0.16)) + jitter;
  const cx1 = x1 + dx * 0.25;
  const cy1 = y1 + dy * 0.25 - lift;
  const cx2 = x1 + dx * 0.75;
  const cy2 = y1 + dy * 0.75 - lift;
  return `M ${x1} ${y1} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${x2} ${y2}`;
}

export const Ed1000bUnit: React.FC<Ed1000bUnitProps> = ({
  ics,
  wires,
  controls,
  sim,
  mode,
  wireStyle,
  placingIcType,
  activeWireColor,
  showPinouts,
  showLiveSignals,
  selectedIcId,
  selectedWireId,
  onAddWire,
  onDeleteWire,
  onSelectWire,
  onPlaceIc,
  onDeleteIc,
  onSelectIc,
  onTogglePower,
  onToggleSwitch,
  onSetPulser,
  onSetMomentary,
  onToggleCommonMode,
  onChangePot,
  onHoverNode,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [wireStart, setWireStart] = useState<string | null>(null);
  const [mouseSvg, setMouseSvg] = useState<{ x: number; y: number } | null>(null);
  const [hoveredNode, setHoveredNode] = useState<string | null>(null);
  const [hoveredWireId, setHoveredWireId] = useState<string | null>(null);
  const [ghostIc, setGhostIc] = useState<{ board: 0 | 1 | 2; startCol: number } | null>(null);

  // Map every IC pin breadboard hole -> friendly pin description
  const icHolePinMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const ic of ics) {
      const def = IC_CATALOG[ic.type];
      for (let p = 1; p <= 14; p++) {
        const hole = getIcPinHoleId(ic.board, ic.startCol, p);
        const pinDef = def.pins[p - 1];
        // Also associate whole 5-hole strip so hovering any hole in that column tells you the IC pin!
        const strip = getElectricalGroup(hole);
        map.set(strip, `CI ${ic.type} • Pino ${p} (${pinDef.name})`);
      }
    }
    return map;
  }, [ics]);

  const getStripState = (groupId: string): LogicLevel => {
    const root = sim.holeGroupMap.get(groupId);
    if (!root) return 'Z';
    return sim.nodeStates.get(root) ?? 'Z';
  };

  const clientToSvg = (e: React.MouseEvent): { x: number; y: number } | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const ctm = svg.getScreenCTM();
    if (ctm) {
      const pt = svg.createSVGPoint();
      pt.x = e.clientX;
      pt.y = e.clientY;
      const svgPt = pt.matrixTransform(ctm.inverse());
      return { x: svgPt.x, y: svgPt.y };
    }
    const rect = svg.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * CANVAS_WIDTH;
    const y = ((e.clientY - rect.top) / rect.height) * CANVAS_HEIGHT;
    return { x, y };
  };

  const handleSvgMouseMove = (e: React.MouseEvent) => {
    const pt = clientToSvg(e);
    if (!pt) return;
    setMouseSvg(pt);

    if (mode === 'place-ic' && placingIcType) {
      // Find nearest breadboard and column
      let matchedBoard: 0 | 1 | 2 | null = null;
      for (const b of BOARDS) {
        if (pt.y >= b.topY - 8 && pt.y <= b.bottomY + 8) {
          matchedBoard = b.board;
          break;
        }
      }
      if (matchedBoard !== null && pt.x >= BB_START_X - 10 && pt.x <= colToX(BB_COLS) + 10) {
        const rawCol = Math.round((pt.x - BB_START_X) / COL_PITCH) + 1 - 3;
        const clampedCol = Math.max(1, Math.min(BB_COLS - 6, rawCol));
        setGhostIc({ board: matchedBoard, startCol: clampedCol });
      } else {
        setGhostIc(null);
      }
    } else if (ghostIc) {
      setGhostIc(null);
    }
  };

  const canPlaceIcAt = (board: 0 | 1 | 2, startCol: number): boolean => {
    if (startCol < 1 || startCol > BB_COLS - 6) return false;
    const endCol = startCol + 6;
    for (const ic of ics) {
      if (ic.board !== board) continue;
      const icEnd = ic.startCol + 6;
      if (!(endCol < ic.startCol || startCol > icEnd)) {
        return false;
      }
    }
    return true;
  };

  const handleHoleClick = (nodeId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (mode === 'place-ic' && placingIcType && ghostIc) {
      if (canPlaceIcAt(ghostIc.board, ghostIc.startCol)) {
        onPlaceIc(ghostIc.board, ghostIc.startCol, placingIcType);
      }
      return;
    }
    if (mode === 'erase') {
      return;
    }
    // Wiring mode
    onSelectIc(null);
    onSelectWire(null);
    if (!wireStart) {
      setWireStart(nodeId);
    } else if (wireStart === nodeId) {
      setWireStart(null);
    } else {
      onAddWire(wireStart, nodeId);
      setWireStart(null);
    }
  };

  const handleBackgroundClick = () => {
    if (mode === 'place-ic' && placingIcType && ghostIc) {
      if (canPlaceIcAt(ghostIc.board, ghostIc.startCol)) {
        onPlaceIc(ghostIc.board, ghostIc.startCol, placingIcType);
      }
      return;
    }
    setWireStart(null);
    onSelectIc(null);
    onSelectWire(null);
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    if (wireStart) {
      setWireStart(null);
    }
  };

  const hoveredGroup = hoveredNode ? getElectricalGroup(hoveredNode) : null;

  const setHover = (nodeId: string | null) => {
    setHoveredNode(nodeId);
    if (!nodeId) {
      onHoverNode(null, null);
      return;
    }
    const grp = getElectricalGroup(nodeId);
    onHoverNode(nodeId, icHolePinMap.get(grp) ?? null);
  };

  const renderSocket = (
    id: string,
    x: number,
    y: number,
    color: 'yellow' | 'red' | 'black' | 'green' | 'blue',
    kind: 'binding' | 'socket'
  ) => {
    const isStart = wireStart === id;
    const isHover = hoveredNode === id;
    const lv = getStripState(id);
    const fillMap = {
      yellow: '#eab308',
      red: '#dc2626',
      black: '#1f2937',
      green: '#15803d',
      blue: '#2563eb',
    };
    const strokeMap = {
      yellow: '#a16207',
      red: '#7f1d1d',
      black: '#030712',
      green: '#14532d',
      blue: '#1e3a8a',
    };
    const r = kind === 'binding' ? 14 : 9.5;
    const innerR = kind === 'binding' ? 5.5 : 3.8;

    return (
      <g
        key={id}
        className="clickable-jack"
        onClick={(e) => handleHoleClick(id, e)}
        onMouseEnter={() => setHover(id)}
        onMouseLeave={() => setHover(null)}
      >
        {/* Live signal halo */}
        {showLiveSignals && controls.powerOn && lv !== 'Z' && (
          <circle
            cx={x}
            cy={y}
            r={r + 4}
            fill="none"
            stroke={lv === 'H' ? '#ef4444' : lv === 'L' ? '#3b82f6' : '#facc15'}
            strokeWidth={2.2}
            opacity={0.85}
          />
        )}
        {/* Outer collar */}
        <circle
          cx={x}
          cy={y}
          r={r}
          fill={fillMap[color]}
          stroke={isStart ? '#22d3ee' : isHover ? '#ffffff' : strokeMap[color]}
          strokeWidth={isStart || isHover ? 2.5 : 1.8}
          filter="url(#drop-sm)"
        />
        {/* Inner metallic ring */}
        <circle cx={x} cy={y} r={r - 3.5} fill="none" stroke="rgba(255,255,255,0.28)" strokeWidth={1} />
        {/* Center socket hole */}
        <circle cx={x} cy={y} r={innerR} fill="#0f172a" stroke="#64748b" strokeWidth={0.8} />
      </g>
    );
  };

  const renderKnob = (
    x: number,
    y: number,
    value: number,
    which: '10k' | '500k'
  ) => {
    const angle = -135 + value * 270;
    return (
      <g
        className="clickable-control"
        onClick={(e) => {
          e.stopPropagation();
          const next = value >= 0.99 ? 0 : Math.min(1, +(value + 0.125).toFixed(3));
          onChangePot(which, next);
        }}
        onWheel={(e) => {
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.06 : -0.06;
          onChangePot(which, Math.max(0, Math.min(1, +(value + delta).toFixed(3))));
        }}
      >
        <title>Clique ou use o scroll para girar ({Math.round(value * 100)}%)</title>
        {/* Dark knurled base */}
        <circle cx={x} cy={y} r={22} fill="#1f2326" stroke="#0b0d0e" strokeWidth={2} filter="url(#drop-md)" />
        {/* Beige vintage cap */}
        <circle cx={x} cy={y} r={15.5} fill="url(#knob-cap)" stroke="#6b644e" strokeWidth={1} />
        {/* Indicator line */}
        <g transform={`rotate(${angle}, ${x}, ${y})`}>
          <line x1={x} y1={y - 3} x2={x} y2={y - 16} stroke="#111827" strokeWidth={2.5} strokeLinecap="round" />
        </g>
      </g>
    );
  };

  const renderCommonModeSwitch = (x: number, y: number, side: 'left' | 'right', modeVal: 'ANODE' | 'CATHODE') => {
    const isAnode = modeVal === 'ANODE';
    return (
      <g
        className="clickable-control"
        onClick={(e) => {
          e.stopPropagation();
          onToggleCommonMode(side);
        }}
      >
        <title>
          Modo Comum ({side === 'left' ? 'Esquerdo' : 'Direito'}): {isAnode ? 'ANODE (LED acende em LOW / 0)' : 'CATHODE (LED acende em HIGH / 1)'} — Clique para alternar
        </title>
        <text x={x} y={y - 26} textAnchor="middle" fontSize={8.5} fontWeight={700} fill="#1e2226">
          COMMON MODE
        </text>
        <text
          x={x}
          y={y - 14}
          textAnchor="middle"
          fontSize={8}
          fontWeight={isAnode ? 800 : 600}
          fill={isAnode ? '#b91c1c' : '#334155'}
        >
          ANODE
        </text>
        <rect x={x - 10} y={y - 8} width={20} height={32} rx={3} fill="#18181b" stroke="#52525b" strokeWidth={1.5} />
        <rect
          x={x - 7}
          y={isAnode ? y - 5 : y + 8}
          width={14}
          height={13}
          rx={2}
          fill="#52525b"
          stroke="#9ca3af"
          strokeWidth={0.8}
        />
        <text
          x={x}
          y={y + 36}
          textAnchor="middle"
          fontSize={8}
          fontWeight={!isAnode ? 800 : 600}
          fill={!isAnode ? '#15803d' : '#334155'}
        >
          CATHODE
        </text>
      </g>
    );
  };

  // Wire start coordinates for elastic preview
  const wireStartCoords = wireStart ? getNodeCoords(wireStart) : null;

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${CANVAS_WIDTH} ${CANVAS_HEIGHT}`}
      className={`ed1000b-svg mode-${mode}`}
      onMouseMove={handleSvgMouseMove}
      onClick={handleBackgroundClick}
      onContextMenu={handleContextMenu}
    >
      <defs>
        {/* Hammered metallic paint texture */}
        <linearGradient id="chassis-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#d0d3cb" />
          <stop offset="48%" stopColor="#c2c6be" />
          <stop offset="100%" stopColor="#aeb3aa" />
        </linearGradient>

        <filter id="metal-grain" x="0%" y="0%" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" result="noise" />
          <feColorMatrix
            type="matrix"
            values="0 0 0 0 0.2  0 0 0 0 0.22  0 0 0 0 0.2  0 0 0 0.08 0"
          />
          <feComposite in2="SourceGraphic" operator="in" />
        </filter>

        <linearGradient id="bakelite-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#351f14" />
          <stop offset="50%" stopColor="#45291a" />
          <stop offset="100%" stopColor="#2c1910" />
        </linearGradient>

        <linearGradient id="bb-plastic" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#faf9f4" />
          <stop offset="100%" stopColor="#eceae0" />
        </linearGradient>

        <linearGradient id="meter-face" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#eef2f5" />
        </linearGradient>

        <radialGradient id="knob-cap" cx="35%" cy="30%" r="65%">
          <stop offset="0%" stopColor="#ded8be" />
          <stop offset="70%" stopColor="#bdb595" />
          <stop offset="100%" stopColor="#8d866b" />
        </radialGradient>

        <radialGradient id="led-on" cx="35%" cy="30%" r="65%">
          <stop offset="0%" stopColor="#ff9999" />
          <stop offset="45%" stopColor="#ff1e1e" />
          <stop offset="100%" stopColor="#990000" />
        </radialGradient>

        <radialGradient id="led-off" cx="35%" cy="30%" r="65%">
          <stop offset="0%" stopColor="#822929" />
          <stop offset="65%" stopColor="#4f1515" />
          <stop offset="100%" stopColor="#2c0b0b" />
        </radialGradient>

        <radialGradient id="btn-orange" cx="35%" cy="30%" r="65%">
          <stop offset="0%" stopColor="#fbbf24" />
          <stop offset="60%" stopColor="#d97706" />
          <stop offset="100%" stopColor="#92400e" />
        </radialGradient>

        <filter id="red-glow" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="2.6" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>

        <filter id="drop-sm" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="1.5" stdDeviation="1.4" floodOpacity="0.35" />
        </filter>

        <filter id="drop-md" x="-25%" y="-25%" width="150%" height="150%">
          <feDropShadow dx="1" dy="2.5" stdDeviation="2.4" floodOpacity="0.45" />
        </filter>

        <filter id="wire-shadow" filterUnits="userSpaceOnUse" x="0" y="0" width={CANVAS_WIDTH} height={CANVAS_HEIGHT}>
          <feDropShadow dx="0" dy="2.5" stdDeviation="1.8" floodColor="#000" floodOpacity="0.32" />
        </filter>
      </defs>

      {/* ==================== OUTER METALLIC CHASSIS ==================== */}
      <rect
        x={4}
        y={4}
        width={CANVAS_WIDTH - 8}
        height={CANVAS_HEIGHT - 8}
        rx={16}
        fill="url(#chassis-bg)"
        stroke="#6d726c"
        strokeWidth={3}
      />
      {/* Subtle inner bevel highlight */}
      <rect
        x={9}
        y={9}
        width={CANVAS_WIDTH - 18}
        height={CANVAS_HEIGHT - 18}
        rx={12}
        fill="none"
        stroke="rgba(255,255,255,0.45)"
        strokeWidth={1.5}
      />

      {/* Ventilation slots top-left & top-right (just like the real ED-1000B!) */}
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <React.Fragment key={i}>
          <rect x={28 + i * 16} y={24} width={6} height={24} rx={3} fill="#1f2326" />
          <rect x={1182 + i * 16} y={24} width={6} height={24} rx={3} fill="#1f2326" />
        </React.Fragment>
      ))}

      {/* ==================== TOP BAR: MODEL, DISPLAY, LEDS ==================== */}
      <text
        x={386}
        y={40}
        fontSize={16}
        fontWeight={800}
        fontFamily="Share Tech Mono, JetBrains Mono, monospace"
        letterSpacing={1.5}
        fill="#1e2226"
      >
        ED-1000B
      </text>
      <text
        x={495}
        y={40}
        fontSize={19}
        fontWeight={800}
        fontFamily="Inter, sans-serif"
        letterSpacing={2.2}
        fill="#1e2226"
      >
        LOGIC LAB UNIT
      </text>

      {/* Left COMMON MODE switch */}
      {renderCommonModeSwitch(264, 78, 'left', controls.leftCommonMode)}

      {/* Left 4 LEDs + Labels (D, C, B, A) */}
      {(['D', 'C', 'B', 'A'] as const).map((lbl, idx) => {
        const x = 356 + idx * 66;
        const isLit = sim.leftLeds[idx];
        return (
          <g key={`L-${lbl}`}>
            <text x={x} y={64} textAnchor="middle" fontSize={12} fontWeight={800} fill="#1e2226">
              {lbl}
            </text>
            {/* LED bezel */}
            <circle cx={x} cy={80} r={8.5} fill="#2b2f33" stroke="#64748b" strokeWidth={1} />
            <circle
              cx={x}
              cy={80}
              r={6.5}
              fill={isLit ? 'url(#led-on)' : 'url(#led-off)'}
              filter={isLit ? 'url(#red-glow)' : undefined}
            />
          </g>
        );
      })}

      {/* Center Dual 7-Segment Display Window */}
      <g>
        {/* Arrows left and right */}
        <text x={594} y={92} textAnchor="middle" fontSize={18} fontWeight={800} fill="#1e2226">
          ←
        </text>
        <text x={744} y={92} textAnchor="middle" fontSize={18} fontWeight={800} fill="#1e2226">
          →
        </text>
        {/* Dark smoked acrylic bezel */}
        <rect
          x={612}
          y={46}
          width={114}
          height={78}
          rx={6}
          fill="#0b0d0e"
          stroke="#475569"
          strokeWidth={2.5}
          filter="url(#drop-sm)"
        />
        <rect x={616} y={50} width={106} height={70} rx={3} fill="#140909" />
        {/* Left & Right 7-segment digits */}
        <SevenSegment x={626} y={57} scale={0.98} char={sim.leftHex} lit={controls.powerOn && !sim.overload} />
        <SevenSegment x={678} y={57} scale={0.98} char={sim.rightHex} lit={controls.powerOn && !sim.overload} />
      </g>

      {/* Right 4 LEDs + Labels (D, C, B, A) */}
      {(['D', 'C', 'B', 'A'] as const).map((lbl, idx) => {
        const x = 786 + idx * 66;
        const isLit = sim.rightLeds[idx];
        return (
          <g key={`R-${lbl}`}>
            <text x={x} y={64} textAnchor="middle" fontSize={12} fontWeight={800} fill="#1e2226">
              {lbl}
            </text>
            <circle cx={x} cy={80} r={8.5} fill="#2b2f33" stroke="#64748b" strokeWidth={1} />
            <circle
              cx={x}
              cy={80}
              r={6.5}
              fill={isLit ? 'url(#led-on)' : 'url(#led-off)'}
              filter={isLit ? 'url(#red-glow)' : undefined}
            />
          </g>
        );
      })}

      {/* Right COMMON MODE switch */}
      {renderCommonModeSwitch(1068, 78, 'right', controls.rightCommonMode)}

      {/* ==================== LEFT PANEL: AMMETER, POWER, 500k POT, BUZZER, ON/OFF ==================== */}
      <AnalogMeter
        x={28}
        y={132}
        width={158}
        height={102}
        title="AMPERE"
        unit="DC (A)"
        min={0}
        max={1}
        value={sim.ammeterA}
        ticks={[0, 0.2, 0.4, 0.6, 0.8, 1.0]}
        dangerFrom={0.8}
      />

      {/* Power Binding Post Labels */}
      <text x={144} y={278} textAnchor="end" fontSize={11} fontWeight={800} fill="#b91c1c">
        +5V DC
      </text>
      <text x={144} y={322} textAnchor="end" fontSize={11} fontWeight={800} fill="#111827">
        GND (0V)
      </text>
      <text x={144} y={366} textAnchor="end" fontSize={10} fontWeight={700} fill="#166534">
        COM / ⏚
      </text>

      {/* 500kΩ Potentiometer */}
      <text x={66} y={404} textAnchor="middle" fontSize={11.5} fontWeight={800} fill="#1e2226">
        500kΩ
      </text>
      {renderKnob(66, 454, controls.pot500k, '500k')}
      {/* Resistor schematic lines connecting pot jacks */}
      <path
        d="M 116,422 L 104,422 L 104,486 L 116,486 M 104,454 L 116,454"
        fill="none"
        stroke="#334155"
        strokeWidth={1.3}
      />

      {/* AC5V & BUZZER labels */}
      <text x={176} y={525} textAnchor="middle" fontSize={10.5} fontWeight={800} fill="#1e2226">
        AC5V
      </text>
      <text x={112} y={525} textAnchor="middle" fontSize={10.5} fontWeight={800} fill="#1e2226">
        BUZZER
      </text>
      {sim.buzzerActive && (
        <g>
          <circle cx={112} cy={542} r={16} fill="none" stroke="#f59e0b" strokeWidth={2} className="pulse-ring" />
          <text x={112} y={572} textAnchor="middle" fontSize={9.5} fontWeight={800} fill="#b45309">
            ♪ BIP!
          </text>
        </g>
      )}

      {/* DC OVER LOAD lamp */}
      <g>
        <text x={114} y={604} textAnchor="middle" fontSize={10} fontWeight={800} fill={sim.overload ? '#dc2626' : '#1e2226'}>
          DC OVER LOAD
        </text>
        <circle cx={114} cy={628} r={13} fill="#9ca3af" stroke="#374151" strokeWidth={2} />
        <circle
          cx={114}
          cy={628}
          r={8}
          fill={sim.overload ? 'url(#led-on)' : '#3f1d1d'}
          filter={sim.overload ? 'url(#red-glow)' : undefined}
          className={sim.overload ? 'blink-fast' : undefined}
        />
      </g>

      {/* MAIN POWER ROCKER SWITCH (ON/OFF) */}
      <g
        className="clickable-control"
        onClick={(e) => {
          e.stopPropagation();
          onTogglePower();
        }}
      >
        <title>Chave Geral de Alimentação ({controls.powerOn ? 'LIGADA' : 'DESLIGADA'})</title>
        <text x={96} y={696} textAnchor="middle" fontSize={12} fontWeight={800} fill="#1e2226">
          POWER {controls.powerOn ? 'ON' : 'OFF'}
        </text>
        <rect x={54} y={708} width={84} height={54} rx={6} fill="#18181b" stroke="#52525b" strokeWidth={2.5} filter="url(#drop-md)" />
        {/* Red lighted rocker */}
        <rect
          x={62}
          y={716}
          width={68}
          height={38}
          rx={4}
          fill={controls.powerOn ? '#ef4444' : '#7f1d1d'}
          stroke={controls.powerOn ? '#fca5a5' : '#450a0a'}
          strokeWidth={1.5}
          filter={controls.powerOn ? 'url(#red-glow)' : undefined}
        />
        <line x1={96} y1={717} x2={96} y2={753} stroke="rgba(0,0,0,0.35)" strokeWidth={2} />
        <text x={78} y={739} textAnchor="middle" fontSize={11} fontWeight={800} fill="#fff">
          I
        </text>
        <text x={114} y={739} textAnchor="middle" fontSize={11} fontWeight={800} fill="#fca5a5">
          O
        </text>
      </g>

      {/* ==================== RIGHT PANEL: VOLTMETER, 10k POT, CLOCKS ==================== */}
      <AnalogMeter
        x={1136}
        y={132}
        width={158}
        height={102}
        title="VOLTS"
        unit="DC (V)"
        min={0}
        max={15}
        value={sim.voltmeterV}
        ticks={[0, 3, 6, 9, 12, 15]}
      />

      {/* Voltmeter jack labels & 10kΩ symbol */}
      <text x={1152} y={276} textAnchor="middle" fontSize={13} fontWeight={800} fill="#b91c1c">
        +
      </text>
      <text x={1198} y={276} textAnchor="middle" fontSize={9.5} fontWeight={700} fill="#334155">
        10kΩ (M)
      </text>
      <text x={1244} y={276} textAnchor="middle" fontSize={14} fontWeight={800} fill="#111827">
        −
      </text>
      <line x1={1166} y1={294} x2={1230} y2={294} stroke="#334155" strokeWidth={1.2} strokeDasharray="3 2" />

      {/* 10kΩ Potentiometer */}
      <text x={1198} y={338} textAnchor="middle" fontSize={11.5} fontWeight={800} fill="#1e2226">
        10kΩ
      </text>
      {renderKnob(1198, 376, controls.pot10k, '10k')}
      <path
        d="M 1152,415 L 1152,406 L 1244,406 L 1244,415 M 1198,406 L 1198,415"
        fill="none"
        stroke="#334155"
        strokeWidth={1.3}
      />

      {/* Clock Generator Block */}
      <text x={1216} y={488} textAnchor="middle" fontSize={10.5} fontWeight={800} fill="#1e2226">
        CLOCK PULSE
      </text>
      {[
        { label: '1Hz', y: 516, active: controls.powerOn && controls.clock1Hz },
        { label: '10Hz', y: 562, active: controls.powerOn && controls.clock10Hz },
        { label: '100Hz', y: 608, active: controls.powerOn && controls.clock100Hz },
      ].map((c) => (
        <g key={c.label}>
          <text x={1194} y={c.y + 4} fontSize={12} fontWeight={800} fontFamily="JetBrains Mono, monospace" fill="#1e2226">
            {c.label}
          </text>
          <circle
            cx={1260}
            cy={c.y}
            r={4.5}
            fill={c.active ? '#ef4444' : '#475569'}
            filter={c.active ? 'url(#red-glow)' : undefined}
          />
        </g>
      ))}

      {/* ==================== BOTTOM BAR: PB1, 5 LOGIC SWITCHES, PB2 PULSER ==================== */}
      {/* Left Momentary Pushbutton (PB1) */}
      <g>
        <path d="M 294,708 L 302,708 M 314,708 L 322,708 M 302,702 L 314,702 M 308,696 L 308,702" stroke="#1e2226" strokeWidth={1.6} fill="none" />
        <g
          className="clickable-control"
          onMouseDown={(e) => {
            e.stopPropagation();
            onSetMomentary(true);
          }}
          onMouseUp={() => onSetMomentary(false)}
          onMouseLeave={() => controls.momentaryPressed && onSetMomentary(false)}
        >
          <title>Botão Momentâneo (NA) — Segure para fechar contato entre os 2 bornes</title>
          <circle cx={308} cy={756} r={19} fill="#cbd5e1" stroke="#475569" strokeWidth={2} filter="url(#drop-sm)" />
          <circle
            cx={308}
            cy={756}
            r={controls.momentaryPressed ? 11.5 : 13}
            fill="url(#btn-orange)"
            stroke="#78350f"
            strokeWidth={1.5}
          />
        </g>
        <text x={308} y={792} textAnchor="middle" fontSize={9.5} fontWeight={700} fill="#1e2226">
          BOTÃO NA
        </text>
      </g>

      {/* 5 LOGIC SLIDE SWITCHES (1..5) */}
      {[0, 1, 2, 3, 4].map((idx) => {
        const x = 432 + idx * 112;
        const isHi = controls.switches[idx];
        return (
          <g key={`sw-${idx}`}>
            <text x={x - 24} y={760} textAnchor="end" fontSize={14} fontWeight={800} fontFamily="JetBrains Mono, monospace" fill="#1e2226">
              {idx + 1}
            </text>
            <text
              x={x + 22}
              y={745}
              fontSize={10}
              fontWeight={isHi ? 800 : 600}
              fill={isHi ? '#b91c1c' : '#475569'}
            >
              HI
            </text>
            <text
              x={x + 22}
              y={776}
              fontSize={10}
              fontWeight={!isHi ? 800 : 600}
              fill={!isHi ? '#1d4ed8' : '#475569'}
            >
              LO
            </text>

            {/* Interactive Slide Switch Body */}
            <g
              className="clickable-control"
              onClick={(e) => {
                e.stopPropagation();
                onToggleSwitch(idx);
              }}
            >
              <title>
                Chave Lógica {idx + 1}: {isHi ? 'HI (+5V / 1)' : 'LO (0V / 0)'} — Clique ou pressione tecla {idx + 1}
              </title>
              <rect
                x={x - 14}
                y={732}
                width={28}
                height={50}
                rx={4}
                fill="#111827"
                stroke="#4b5563"
                strokeWidth={2}
                filter="url(#drop-sm)"
              />
              {/* Status indicator inside slot */}
              <rect
                x={x - 8}
                y={isHi ? 762 : 738}
                width={16}
                height={14}
                rx={2}
                fill={isHi ? '#dc2626' : '#1e3a8a'}
                opacity={controls.powerOn ? 0.85 : 0.25}
              />
              {/* Movable black slide knob */}
              <rect
                x={x - 10}
                y={isHi ? 736 : 756}
                width={20}
                height={22}
                rx={2.5}
                fill="#374151"
                stroke="#9ca3af"
                strokeWidth={1.2}
                style={{ transition: 'y 120ms ease' }}
              />
              {/* Grip ridges on slider */}
              <line x1={x - 6} y1={isHi ? 743 : 763} x2={x + 6} y2={isHi ? 743 : 763} stroke="#6b7280" strokeWidth={1.2} />
              <line x1={x - 6} y1={isHi ? 747 : 767} x2={x + 6} y2={isHi ? 747 : 767} stroke="#6b7280" strokeWidth={1.2} />
              <line x1={x - 6} y1={isHi ? 751 : 771} x2={x + 6} y2={isHi ? 751 : 771} stroke="#6b7280" strokeWidth={1.2} />
            </g>
          </g>
        );
      })}

      {/* Right Debounced Logic Pulser (PB2) */}
      <g>
        {/* Pulse edge symbols */}
        <path d="M 982,730 L 988,730 L 988,722 L 996,722 L 996,730 L 1002,730" fill="none" stroke="#1e2226" strokeWidth={1.6} />
        <path d="M 1042,722 L 1048,722 L 1048,730 L 1056,730 L 1056,722 L 1062,722" fill="none" stroke="#1e2226" strokeWidth={1.6} />
        <g
          className="clickable-control"
          onMouseDown={(e) => {
            e.stopPropagation();
            onSetPulser(true);
          }}
          onMouseUp={() => onSetPulser(false)}
          onMouseLeave={() => controls.pulserPressed && onSetPulser(false)}
        >
          <title>Pulser Lógico com Debounce (Atalho: Barra de Espaço) — Ideal para o Clock do 7474!</title>
          <circle cx={1022} cy={756} r={19} fill="#cbd5e1" stroke="#475569" strokeWidth={2} filter="url(#drop-sm)" />
          <circle
            cx={1022}
            cy={756}
            r={controls.pulserPressed ? 11.5 : 13}
            fill="url(#btn-orange)"
            stroke="#78350f"
            strokeWidth={1.5}
          />
        </g>
        <text x={1022} y={792} textAnchor="middle" fontSize={9.5} fontWeight={700} fill="#1e2226">
          PULSER [ESPAÇO]
        </text>
      </g>

      {/* ==================== CENTER BAKELITE WELL & 3 BREADBOARDS ==================== */}
      <rect
        x={214}
        y={136}
        width={912}
        height={542}
        rx={6}
        fill="url(#bakelite-bg)"
        stroke="#1c110b"
        strokeWidth={3}
      />
      {/* 4 Brass corner mounting screws */}
      {[
        [226, 148],
        [1114, 148],
        [226, 666],
        [1114, 666],
      ].map(([sx, sy], i) => (
        <g key={`screw-${i}`}>
          <circle cx={sx} cy={sy} r={6} fill="#926239" stroke="#3b2314" strokeWidth={1.2} />
          <line x1={sx - 3.5} y1={sy - 1.5} x2={sx + 3.5} y2={sy + 1.5} stroke="#2a160c" strokeWidth={1.4} />
          <line x1={sx - 1.5} y1={sy + 3.5} x2={sx + 1.5} y2={sy - 3.5} stroke="#2a160c" strokeWidth={1.4} />
        </g>
      ))}

      {/* ==================== POWER RAIL STRIPS (0, 1, 2) ==================== */}
      {RAILS.map((r) => {
        const vccGroup = `railstrip:${r.rail}:vcc`;
        const gndGroup = `railstrip:${r.rail}:gnd`;
        const vccHover = hoveredGroup === vccGroup;
        const gndHover = hoveredGroup === gndGroup;
        const vccLv = getStripState(vccGroup);
        const gndLv = getStripState(gndGroup);

        return (
          <g key={`rail-${r.rail}`}>
            <rect
              x={236}
              y={r.topY}
              width={868}
              height={r.bottomY - r.topY}
              rx={3}
              fill="url(#bb-plastic)"
              stroke="#c5c2b6"
              strokeWidth={1.2}
            />
            {/* Continuous red (+) and blue (-) lines just like the photo */}
            <line x1={250} y1={r.vccY + (r.topIsGnd ? 5.5 : -5.5)} x2={1090} y2={r.vccY + (r.topIsGnd ? 5.5 : -5.5)} stroke="#dc2626" strokeWidth={1.4} opacity={0.85} />
            <line x1={250} y1={r.gndY + (r.topIsGnd ? -5.5 : 5.5)} x2={1090} y2={r.gndY + (r.topIsGnd ? -5.5 : 5.5)} stroke="#2563eb" strokeWidth={1.4} opacity={0.85} />

            {/* Polarity symbols on left & right */}
            <text x={244} y={r.vccY + 3.5} textAnchor="middle" fontSize={11} fontWeight={800} fill="#dc2626">+</text>
            <text x={244} y={r.gndY + 3.5} textAnchor="middle" fontSize={12} fontWeight={800} fill="#2563eb">−</text>
            <text x={1096} y={r.vccY + 3.5} textAnchor="middle" fontSize={11} fontWeight={800} fill="#dc2626">+</text>
            <text x={1096} y={r.gndY + 3.5} textAnchor="middle" fontSize={12} fontWeight={800} fill="#2563eb">−</text>

            {/* Continuity highlight bars when hovered or live signals enabled */}
            {(vccHover || (showLiveSignals && controls.powerOn && vccLv !== 'Z')) && (
              <rect
                x={252}
                y={r.vccY - 4}
                width={836}
                height={8}
                rx={3}
                fill={
                  vccHover
                    ? 'rgba(34, 211, 238, 0.35)'
                    : vccLv === 'H'
                      ? 'rgba(239, 68, 68, 0.28)'
                      : vccLv === 'L'
                        ? 'rgba(59, 130, 246, 0.28)'
                        : 'rgba(250, 204, 21, 0.5)'
                }
                pointerEvents="none"
              />
            )}
            {(gndHover || (showLiveSignals && controls.powerOn && gndLv !== 'Z')) && (
              <rect
                x={252}
                y={r.gndY - 4}
                width={836}
                height={8}
                rx={3}
                fill={
                  gndHover
                    ? 'rgba(34, 211, 238, 0.35)'
                    : gndLv === 'H'
                      ? 'rgba(239, 68, 68, 0.28)'
                      : gndLv === 'L'
                        ? 'rgba(59, 130, 246, 0.28)'
                        : 'rgba(250, 204, 21, 0.5)'
                }
                pointerEvents="none"
              />
            )}

            {/* Rail Holes */}
            {RAIL_HOLE_COLS.map((col) => {
              const cx = colToX(col);
              const vccId = `rail:${r.rail}:vcc:${col}`;
              const gndId = `rail:${r.rail}:gnd:${col}`;
              return (
                <React.Fragment key={`rh-${r.rail}-${col}`}>
                  <rect
                    x={cx - 3}
                    y={r.vccY - 3}
                    width={6}
                    height={6}
                    rx={1}
                    fill={wireStart === vccId ? '#06b6d4' : '#26292e'}
                    stroke={wireStart === vccId ? '#cffafe' : '#9ca3af'}
                    strokeWidth={0.7}
                    className="bb-hole"
                    onClick={(e) => handleHoleClick(vccId, e)}
                    onMouseEnter={() => setHover(vccId)}
                    onMouseLeave={() => setHover(null)}
                  />
                  <rect
                    x={cx - 3}
                    y={r.gndY - 3}
                    width={6}
                    height={6}
                    rx={1}
                    fill={wireStart === gndId ? '#06b6d4' : '#26292e'}
                    stroke={wireStart === gndId ? '#cffafe' : '#9ca3af'}
                    strokeWidth={0.7}
                    className="bb-hole"
                    onClick={(e) => handleHoleClick(gndId, e)}
                    onMouseEnter={() => setHover(gndId)}
                    onMouseLeave={() => setHover(null)}
                  />
                </React.Fragment>
              );
            })}
          </g>
        );
      })}

      {/* ==================== 3 MAIN TERMINAL BREADBOARDS ==================== */}
      {BOARDS.map((b) => (
        <g key={`board-${b.board}`}>
          {/* White molded plastic body */}
          <rect
            x={236}
            y={b.topY}
            width={868}
            height={b.bottomY - b.topY}
            rx={3}
            fill="url(#bb-plastic)"
            stroke="#c5c2b6"
            strokeWidth={1.2}
          />
          {/* Center DIP trench */}
          <rect
            x={244}
            y={b.trenchCenterY - 6}
            width={852}
            height={12}
            rx={2}
            fill="#dbd8cd"
            stroke="#c2bfb2"
            strokeWidth={0.8}
          />

          {/* Row Letters (a..j) on left and right margins */}
          {ALL_ROWS.map((row) => (
            <React.Fragment key={`lbl-${b.board}-${row}`}>
              <text x={244} y={b.rowY[row] + 3} textAnchor="middle" fontSize={7.5} fontWeight={700} fill="#6b7280" fontFamily="JetBrains Mono, monospace">
                {row}
              </text>
              <text x={1096} y={b.rowY[row] + 3} textAnchor="middle" fontSize={7.5} fontWeight={700} fill="#6b7280" fontFamily="JetBrains Mono, monospace">
                {row}
              </text>
            </React.Fragment>
          ))}

          {/* Column numbers (1, 5, 10, ..., 60) */}
          {Array.from({ length: BB_COLS }, (_, i) => i + 1)
            .filter((c) => c === 1 || c % 5 === 0)
            .map((col) => (
              <text
                key={`cnum-${b.board}-${col}`}
                x={colToX(col)}
                y={b.topY + 7.5}
                textAnchor="middle"
                fontSize={6.8}
                fontWeight={700}
                fill="#78716c"
                fontFamily="JetBrains Mono, monospace"
              >
                {col}
              </text>
            ))}

          {/* Strip continuity highlight rectangles (5-hole vertical columns) */}
          {Array.from({ length: BB_COLS }, (_, i) => i + 1).map((col) => {
            const cx = colToX(col);
            const topStrip = `strip:${b.board}:top:${col}`;
            const botStrip = `strip:${b.board}:bot:${col}`;
            const topHover = hoveredGroup === topStrip;
            const botHover = hoveredGroup === botStrip;
            const topLv = showLiveSignals && controls.powerOn ? getStripState(topStrip) : 'Z';
            const botLv = showLiveSignals && controls.powerOn ? getStripState(botStrip) : 'Z';

            const colorFor = (hover: boolean, lv: LogicLevel) => {
              if (hover) return 'rgba(34, 211, 238, 0.36)';
              if (lv === 'H') return 'rgba(239, 68, 68, 0.24)';
              if (lv === 'L') return 'rgba(59, 130, 246, 0.22)';
              if (lv === 'X') return 'rgba(250, 204, 21, 0.55)';
              return null;
            };

            const topFill = colorFor(topHover, topLv);
            const botFill = colorFor(botHover, botLv);

            return (
              <React.Fragment key={`hl-${b.board}-${col}`}>
                {topFill && (
                  <rect
                    x={cx - 4.5}
                    y={b.rowY.a - 4.5}
                    width={9}
                    height={b.rowY.e - b.rowY.a + 9}
                    rx={3}
                    fill={topFill}
                    pointerEvents="none"
                  />
                )}
                {botFill && (
                  <rect
                    x={cx - 4.5}
                    y={b.rowY.f - 4.5}
                    width={9}
                    height={b.rowY.j - b.rowY.f + 9}
                    rx={3}
                    fill={botFill}
                    pointerEvents="none"
                  />
                )}
              </React.Fragment>
            );
          })}

          {/* All 63 x 10 Breadboard Holes */}
          {Array.from({ length: BB_COLS }, (_, i) => i + 1).map((col) => {
            const cx = colToX(col);
            return ALL_ROWS.map((row) => {
              const holeId = `bb:${b.board}:${row}:${col}`;
              const cy = b.rowY[row];
              const isStart = wireStart === holeId;
              return (
                <rect
                  key={holeId}
                  x={cx - 3}
                  y={cy - 3}
                  width={6}
                  height={6}
                  rx={1}
                  fill={isStart ? '#06b6d4' : '#26292e'}
                  stroke={isStart ? '#cffafe' : '#a8a29e'}
                  strokeWidth={isStart ? 1.2 : 0.65}
                  className="bb-hole"
                  onClick={(e) => handleHoleClick(holeId, e)}
                  onMouseEnter={() => setHover(holeId)}
                  onMouseLeave={() => setHover(null)}
                />
              );
            });
          })}
        </g>
      ))}

      {/* ==================== PLACED 74xx INTEGRATED CIRCUITS ==================== */}
      {ics.map((ic) => {
        const b = BOARDS[ic.board];
        const def = IC_CATALOG[ic.type];
        const xLeft = colToX(ic.startCol) - 5.5;
        const width = 6 * COL_PITCH + 11;
        const yTop = b.rowY.e + 2;
        const height = b.rowY.f - b.rowY.e - 4;
        const pwr = sim.icPowered.get(ic.id);
        const isSelected = selectedIcId === ic.id;
        const isBurned = Boolean(ic.burned);

        return (
          <g
            key={ic.id}
            className={`placed-ic ${mode === 'erase' ? 'erase-target' : ''} ${isBurned ? 'ic-burned' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              if (mode === 'erase') {
                onDeleteIc(ic.id);
              } else {
                onSelectIc(isSelected ? null : ic.id);
                onSelectWire(null);
              }
            }}
          >
            <title>
              {isBurned
                ? `🔥 CI ${ic.type} QUEIMADO! ${ic.burnReason ?? 'Sofreu curto-circuito.'} Clique no CI para substituí-lo por um novo.`
                : `${def.fullName} — ${pwr?.powered ? 'Alimentado (+5V / GND OK)' : !controls.powerOn ? 'Fonte desligada' : `Sem alimentação! (${!pwr?.vccOk ? `Falta +5V no Pino ${getPowerPins(ic.type).vcc}` : ''}${!pwr?.vccOk && !pwr?.gndOk ? ' e ' : ''}${!pwr?.gndOk ? `Falta GND no Pino ${getPowerPins(ic.type).gnd}` : ''})`}`}
            </title>

            {/* 14 Metallic DIP Pins */}
            {Array.from({ length: 7 }, (_, i) => {
              const px = colToX(ic.startCol + i);
              return (
                <React.Fragment key={`pin-${i}`}>
                  {/* Top leg (pins 14..8) */}
                  <rect
                    x={px - 2.3}
                    y={b.rowY.e - 3}
                    width={4.6}
                    height={6}
                    rx={0.8}
                    fill={isBurned ? '#fca5a5' : '#cbd5e1'}
                    stroke={isBurned ? '#991b1b' : '#64748b'}
                    strokeWidth={0.6}
                  />
                  {/* Bottom leg (pins 1..7) */}
                  <rect
                    x={px - 2.3}
                    y={b.rowY.f - 3}
                    width={4.6}
                    height={6}
                    rx={0.8}
                    fill={isBurned ? '#fca5a5' : '#cbd5e1'}
                    stroke={isBurned ? '#991b1b' : '#64748b'}
                    strokeWidth={0.6}
                  />
                </React.Fragment>
              );
            })}

            {/* Red danger halo behind burned IC */}
            {isBurned && (
              <rect
                x={xLeft - 3}
                y={yTop - 3}
                width={width + 6}
                height={height + 6}
                rx={4.5}
                fill="none"
                stroke="#ef4444"
                strokeWidth={2.4}
                filter="url(#red-glow)"
                className="blink-fast"
              />
            )}

            {/* Epoxy DIP-14 Chip Body */}
            <rect
              x={xLeft}
              y={yTop}
              width={width}
              height={height}
              rx={2.5}
              fill={isBurned ? '#7f1d1d' : '#18181b'}
              stroke={isSelected ? '#38bdf8' : isBurned ? '#ef4444' : '#3f3f46'}
              strokeWidth={isSelected || isBurned ? 2 : 1}
              filter="url(#drop-md)"
            />
            {/* Top specular sheen */}
            <rect x={xLeft + 2} y={yTop + 1.5} width={width - 4} height={4} rx={1} fill={isBurned ? 'rgba(254,202,202,0.18)' : 'rgba(255,255,255,0.08)'} />
            {/* Left Pin-1 Notch */}
            <path
              d={`M ${xLeft},${yTop + height / 2 - 4.5} A 4.5,4.5 0 0 1 ${xLeft},${yTop + height / 2 + 4.5} Z`}
              fill={isBurned ? '#450a0a' : '#3f3f46'}
            />
            {/* Pin 1 dimple dot */}
            <circle cx={xLeft + 6} cy={yTop + height - 4.5} r={1.6} fill={isBurned ? '#fca5a5' : '#52525b'} />

            {/* Laser-etched IC Label */}
            <text
              x={xLeft + width / 2 + 2}
              y={yTop + height / 2 + 1}
              textAnchor="middle"
              fontSize={9.2}
              fontWeight={700}
              fontFamily="JetBrains Mono, monospace"
              fill={isBurned ? '#fecaca' : '#e4e4e7'}
            >
              74LS{ic.type.slice(2)}
            </text>
            <text
              x={xLeft + width / 2 + 2}
              y={yTop + height - 2.5}
              textAnchor="middle"
              fontSize={6.2}
              fontWeight={800}
              fontFamily="Inter, sans-serif"
              fill={isBurned ? '#fef08a' : def.accentColor}
            >
              {isBurned ? 'QUEIMADO!' : def.gateType}
            </text>

            {/* Power / Burn status micro-LED on top-right of chip */}
            {(controls.powerOn || isBurned) && (
              <circle
                cx={xLeft + width - 5.5}
                cy={yTop + 5}
                r={2.5}
                fill={isBurned ? '#ef4444' : pwr?.powered ? '#22c55e' : '#f59e0b'}
                className={isBurned ? 'blink-fast' : undefined}
              />
            )}

            {/* Animated smoke puffs on burned IC */}
            {isBurned && (
              <g pointerEvents="none">
                <circle cx={xLeft + width * 0.32} cy={yTop - 2} r={4} fill="#94a3b8" className="smoke-puff smoke-1" />
                <circle cx={xLeft + width * 0.54} cy={yTop - 4} r={5} fill="#cbd5e1" className="smoke-puff smoke-2" />
                <circle cx={xLeft + width * 0.72} cy={yTop - 1} r={3.5} fill="#94a3b8" className="smoke-puff smoke-3" />
              </g>
            )}

            {/* Optional Pinout Labels overlay */}
            {showPinouts && (
              <g pointerEvents="none">
                {def.pins.map((p) => {
                  const isTop = p.pin >= 8;
                  const colIdx = isTop ? 14 - p.pin : p.pin - 1;
                  const px = colToX(ic.startCol + colIdx);
                  const py = isTop ? b.rowY.e - 6 : b.rowY.f + 11.5;
                  const bg =
                    p.role === 'vcc'
                      ? '#dc2626'
                      : p.role === 'gnd'
                        ? '#1e293b'
                        : p.role === 'output'
                          ? '#b45309'
                          : p.role === 'nc'
                            ? '#52525b'
                            : '#0369a1';
                  return (
                    <g key={`po-${p.pin}`}>
                      <rect x={px - 6} y={py - 6} width={12} height={8} rx={1.5} fill={bg} opacity={0.92} />
                      <text
                        x={px}
                        y={py}
                        textAnchor="middle"
                        fontSize={5.2}
                        fontWeight={700}
                        fill="#fff"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {p.name.replace('̅', '').replace(/[()]/g, '')}
                      </text>
                    </g>
                  );
                })}
              </g>
            )}
          </g>
        );
      })}

      {/* ==================== GHOST IC PREVIEW (PLACEMENT MODE) ==================== */}
      {mode === 'place-ic' && placingIcType && ghostIc && (() => {
        const b = BOARDS[ghostIc.board];
        const valid = canPlaceIcAt(ghostIc.board, ghostIc.startCol);
        const xLeft = colToX(ghostIc.startCol) - 5.5;
        const width = 6 * COL_PITCH + 11;
        const yTop = b.rowY.e + 2;
        const height = b.rowY.f - b.rowY.e - 4;
        return (
          <g pointerEvents="none" opacity={0.82}>
            <rect
              x={xLeft}
              y={yTop}
              width={width}
              height={height}
              rx={2.5}
              fill={valid ? '#0f766e' : '#991b1b'}
              stroke={valid ? '#5eead4' : '#fca5a5'}
              strokeWidth={2}
              strokeDasharray="4 2"
            />
            <text
              x={xLeft + width / 2}
              y={yTop + height / 2 + 3}
              textAnchor="middle"
              fontSize={9.5}
              fontWeight={800}
              fill="#fff"
              fontFamily="JetBrains Mono, monospace"
            >
              {placingIcType}
            </text>
          </g>
        );
      })()}

      {/* ==================== PANEL JACKS (BINDING POSTS & SOCKETS) ==================== */}
      {PANEL_JACKS.map((j) => renderSocket(j.id, j.x, j.y, j.color, j.kind))}

      {/* ==================== JUMPER WIRES LAYER ==================== */}
      <g className="wires-layer" style={{ pointerEvents: wireStart || mode === 'place-ic' ? 'none' : 'auto' }}>
        {wires.map((w) => {
          const p1 = getNodeCoords(w.from);
          const p2 = getNodeCoords(w.to);
          if (!p1 || !p2) return null;
          const d = makeWirePath(p1.x, p1.y, p2.x, p2.y, w.id, wireStyle);
          const isSelected = selectedWireId === w.id;
          const isHovered = hoveredWireId === w.id;
          const wireState = getStripState(getElectricalGroup(w.from));

          return (
            <g
              key={w.id}
              className="jumper-wire"
              onMouseEnter={() => setHoveredWireId(w.id)}
              onMouseLeave={() => setHoveredWireId(null)}
              onClick={(e) => {
                e.stopPropagation();
                if (mode === 'erase') {
                  onDeleteWire(w.id);
                } else {
                  onSelectWire(isSelected ? null : w.id);
                  onSelectIc(null);
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onDeleteWire(w.id);
              }}
            >
              <title>Fio jumper — Clique para selecionar ou botão direito para remover</title>
              {/* Invisible thick hit-target for easy clicking */}
              <path d={d} fill="none" stroke="transparent" strokeWidth={12} />

              {/* Selection / Hover / Live-signal outer glow */}
              {(isSelected || isHovered || (showLiveSignals && controls.powerOn && wireState === 'X')) && (
                <path
                  d={d}
                  fill="none"
                  stroke={
                    mode === 'erase' && isHovered
                      ? '#ef4444'
                      : wireState === 'X'
                        ? '#facc15'
                        : '#38bdf8'
                  }
                  strokeWidth={7.5}
                  strokeLinecap="round"
                  opacity={0.75}
                />
              )}

              {/* Main insulated wire body */}
              <path
                d={d}
                fill="none"
                stroke={w.color}
                strokeWidth={3.6}
                strokeLinecap="round"
                filter="url(#wire-shadow)"
              />

              {/* Glossy highlight along wire */}
              <path
                d={d}
                fill="none"
                stroke="rgba(255,255,255,0.34)"
                strokeWidth={1.1}
                strokeLinecap="round"
                pointerEvents="none"
              />

              {/* Plug end pins */}
              <circle cx={p1.x} cy={p1.y} r={3.2} fill={w.color} stroke="#0f172a" strokeWidth={0.9} pointerEvents="none" />
              <circle cx={p2.x} cy={p2.y} r={3.2} fill={w.color} stroke="#0f172a" strokeWidth={0.9} pointerEvents="none" />
            </g>
          );
        })}

        {/* Live Elastic Preview Wire while drawing */}
        {wireStartCoords && mouseSvg && (
          <g pointerEvents="none">
            <path
              d={makeWirePath(wireStartCoords.x, wireStartCoords.y, mouseSvg.x, mouseSvg.y, 'preview', wireStyle)}
              fill="none"
              stroke={activeWireColor}
              strokeWidth={3.6}
              strokeLinecap="round"
              strokeDasharray="7 5"
              opacity={0.9}
            />
            <circle cx={wireStartCoords.x} cy={wireStartCoords.y} r={4.5} fill="#22d3ee" stroke="#0f172a" strokeWidth={1.2} />
            <circle cx={mouseSvg.x} cy={mouseSvg.y} r={4} fill={activeWireColor} stroke="#fff" strokeWidth={1.2} />
          </g>
        )}
      </g>

      {/* Transparent top-layer click zones over panel jacks so stacking multiple wires is always effortless */}
      {mode === 'wire' && (
        <g>
          {PANEL_JACKS.map((j) => (
            <circle
              key={`hit-${j.id}`}
              cx={j.x}
              cy={j.y}
              r={j.kind === 'binding' ? 14 : 10}
              fill="transparent"
              className="clickable-jack"
              onClick={(e) => handleHoleClick(j.id, e)}
              onMouseEnter={() => setHover(j.id)}
              onMouseLeave={() => setHover(null)}
            />
          ))}
        </g>
      )}
    </svg>
  );
};
