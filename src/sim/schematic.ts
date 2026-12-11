import { getElectricalGroup, getIcPinHoleId, PANEL_JACKS } from './boardLayout';
import { simulateCircuit } from './engine';
import { IC_CATALOG } from './icCatalog';
import { IcType, LabControlsState, PlacedIc, Wire } from './types';

export type GateKind = 'NAND' | 'NOT' | 'AND' | 'OR' | 'XOR' | 'DFF' | 'CNT';

/** Rectangular blocks with named pins (7474 flip-flop, 7490 counter) instead of gate symbols. */
export const isBlockKind = (kind: GateKind) => kind === 'DFF' || kind === 'CNT';

export interface SchematicInput {
  id: string; // e.g. 'panel:sw1'
  netRoot: string;
  defaultLabel: string; // 'A', 'B', '1Hz', '+5V', ...
  sourceName: string; // 'SW1', 'SW2', '1Hz', ...
  switchIndex?: number; // 0..4 if it's a logic switch
  x: number;
  y: number;
}

export interface SchematicOutput {
  id: string; // e.g. 'panel:led_L_A'
  netRoot: string;
  defaultLabel: string; // 'X', 'Y', ...
  jackName: string; // 'L-A', 'L-B', 'BUZZER'
  x: number;
  y: number;
}

export interface GatePinRef {
  pin: number;
  name: string;
  netRoot: string;
}

export interface SchematicGate {
  id: string;
  icId: string;
  icType: IcType;
  kind: GateKind;
  unitLabel: string; // e.g. '7400 (U1A)'
  inputs: GatePinRef[];
  outputs: GatePinRef[];
  layer: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RoutedWire {
  id: string;
  netRoot: string;
  points: Array<{ x: number; y: number }>;
  junctions: Array<{ x: number; y: number }>;
  isFeedback?: boolean;
}

export interface SchematicGraph {
  inputs: SchematicInput[];
  gates: SchematicGate[];
  outputs: SchematicOutput[];
  wires: RoutedWire[];
  width: number;
  height: number;
  hasSequential: boolean;
  hasDff: boolean; // circuit uses a 7474 or a 7490
  sequentialChips: IcType[]; // which sequential chips are in the circuit ('7474', '7490')
  hasGateFeedback: boolean; // gates wired in a loop (latch / oscillator)
  warnings: string[];
}

export interface TruthTableRow {
  inputBits: Array<0 | 1>;
  outputBits: Array<0 | 1 | 'X'>;
  isCurrentState: boolean;
}

export interface TruthTableData {
  inputIds: string[];
  inputDefaultLabels: string[];
  inputSwitchIndices: number[];
  outputIds: string[];
  outputDefaultLabels: string[];
  outputJackNames: string[];
  rows: TruthTableRow[];
  expressions: string[]; // One boolean expression per output
  minimalExpressions: string[]; // Minimal sum of products per output (same result as a Karnaugh map)
  isSequential: boolean;
  sequentialByGates: boolean; // sequential because gates are wired in a loop (not because of a 7474)
  sequentialChips: IcType[]; // sequential chips found ('7474', '7490')
}

class SimpleUF {
  private p = new Map<string, string>();
  find(x: string): string {
    let r = x;
    while (this.p.has(r) && this.p.get(r) !== r) r = this.p.get(r)!;
    let c = x;
    while (this.p.has(c) && this.p.get(c) !== r) {
      const n = this.p.get(c)!;
      this.p.set(c, r);
      c = n;
    }
    if (!this.p.has(x)) this.p.set(x, r);
    return r;
  }
  union(a: string, b: string) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.p.set(rb, ra);
  }
}

const OUTPUT_JACK_IDS = [
  { id: 'panel:led_L_A', name: 'L-A' },
  { id: 'panel:led_L_B', name: 'L-B' },
  { id: 'panel:led_L_C', name: 'L-C' },
  { id: 'panel:led_L_D', name: 'L-D' },
  { id: 'panel:led_R_A', name: 'R-A' },
  { id: 'panel:led_R_B', name: 'R-B' },
  { id: 'panel:led_R_C', name: 'R-C' },
  { id: 'panel:led_R_D', name: 'R-D' },
  { id: 'panel:buzzer', name: 'BUZZER' },
];

const SWITCH_JACKS = [
  { id: 'panel:sw1', name: 'SW1', idx: 0 },
  { id: 'panel:sw2', name: 'SW2', idx: 1 },
  { id: 'panel:sw3', name: 'SW3', idx: 2 },
  { id: 'panel:sw4', name: 'SW4', idx: 3 },
  { id: 'panel:sw5', name: 'SW5', idx: 4 },
];

const AUX_INPUT_JACKS = [
  { id: 'panel:pulser_pos', name: 'PUL+' },
  { id: 'panel:pulser_neg', name: 'PUL-' },
  { id: 'panel:clk1', name: '1Hz' },
  { id: 'panel:clk10', name: '10Hz' },
  { id: 'panel:clk100', name: '100Hz' },
  { id: 'panel:ac5v', name: 'AC5V' },
];

function getGatePinY(gate: SchematicGate, isOutput: boolean, index: number): number {
  const list = isOutput ? gate.outputs : gate.inputs;
  const count = list.length;
  if (count === 1) return gate.y + gate.height / 2;
  const pad = isBlockKind(gate.kind) ? 16 : 14;
  const usable = gate.height - pad * 2;
  return gate.y + pad + (usable * index) / (count - 1);
}

export function extractSchematic(
  ics: PlacedIc[],
  wires: Wire[],
  controls: LabControlsState
): SchematicGraph {
  const uf = new SimpleUF();
  for (const j of PANEL_JACKS) uf.find(j.id);

  // Track which electrical groups have at least one user wire touching them
  const wiredGroups = new Set<string>();
  const wiredJackIds = new Set<string>();

  for (const w of wires) {
    const gf = getElectricalGroup(w.from);
    const gt = getElectricalGroup(w.to);
    uf.union(gf, gt);
    wiredGroups.add(gf);
    wiredGroups.add(gt);
    if (w.from.startsWith('panel:')) wiredJackIds.add(w.from);
    if (w.to.startsWith('panel:')) wiredJackIds.add(w.to);
  }

  // Also run simulation to know which ICs are powered
  const sim = simulateCircuit(ics, wires, controls, new Map());
  // Loop detection needs the ICs powered, so check with power ON even if the bench is off
  const loopSim = controls.powerOn ? sim : simulateCircuit(ics, wires, { ...controls, powerOn: true }, new Map());

  const vccRoot = uf.find('panel:vcc');
  const gndRoot = uf.find('panel:gnd');
  const gnd2Root = uf.find('panel:gnd2');

  // Build all candidate gate units from non-burned ICs
  const allGates: SchematicGate[] = [];
  const netProducer = new Map<string, { gate: SchematicGate; outIndex: number }>();

  ics.forEach((ic, icIdx) => {
    if (ic.burned) return;
    const pwr = sim.icPowered.get(ic.id);
    if (controls.powerOn && !pwr?.powered) return;

    const pinRoot = (pin: number) => uf.find(getElectricalGroup(getIcPinHoleId(ic.board, ic.startCol, pin)));
    const pinHasWire = (pin: number) => wiredGroups.has(getElectricalGroup(getIcPinHoleId(ic.board, ic.startCol, pin)));
    const uTag = `U${icIdx + 1}`;
    const def = IC_CATALOG[ic.type];

    const addUnit = (
      subLetter: string,
      kind: GateKind,
      inPins: number[],
      outPins: number[]
    ) => {
      const anyWired = [...inPins, ...outPins].some((p) => pinHasWire(p));
      if (!anyWired) return;
      const g: SchematicGate = {
        id: `${ic.id}:${subLetter}`,
        icId: ic.id,
        icType: ic.type,
        kind,
        unitLabel: `${ic.type} (${uTag}${subLetter})`,
        inputs: inPins.map((p) => ({
          pin: p,
          name: def.pins[p - 1].name,
          netRoot: pinRoot(p),
        })),
        outputs: outPins.map((p) => ({
          pin: p,
          name: def.pins[p - 1].name,
          netRoot: pinRoot(p),
        })),
        layer: 1,
        x: 0,
        y: 0,
        width: kind === 'CNT' ? 104 : kind === 'DFF' ? 92 : kind === 'NOT' ? 62 : 76,
        height: kind === 'CNT' ? 132 : kind === 'DFF' ? 96 : 52,
      };
      allGates.push(g);
      g.outputs.forEach((o, idx) => {
        netProducer.set(o.netRoot, { gate: g, outIndex: idx });
      });
    };

    if (ic.type === '7400' || ic.type === '7408' || ic.type === '7432' || ic.type === '7486') {
      const kind: GateKind =
        ic.type === '7400' ? 'NAND' : ic.type === '7408' ? 'AND' : ic.type === '7432' ? 'OR' : 'XOR';
      addUnit('A', kind, [1, 2], [3]);
      addUnit('B', kind, [4, 5], [6]);
      addUnit('C', kind, [9, 10], [8]);
      addUnit('D', kind, [12, 13], [11]);
    } else if (ic.type === '7404') {
      addUnit('A', 'NOT', [1], [2]);
      addUnit('B', 'NOT', [3], [4]);
      addUnit('C', 'NOT', [5], [6]);
      addUnit('D', 'NOT', [9], [8]);
      addUnit('E', 'NOT', [11], [10]);
      addUnit('F', 'NOT', [13], [12]);
    } else if (ic.type === '7474') {
      // Order pins cleanly on DFF box: D, CLK, PRE, CLR -> Q, Q̅
      addUnit('A', 'DFF', [2, 3, 4, 1], [5, 6]);
      addUnit('B', 'DFF', [12, 11, 10, 13], [9, 8]);
    } else if (ic.type === '7490') {
      // Counter block: CKA, CKB, R0(1), R0(2), R9(1), R9(2) -> QA, QB, QC, QD
      addUnit('A', 'CNT', [14, 1, 2, 3, 6, 7], [12, 9, 8, 11]);
    }
  });

  // Identify connected outputs
  const activeOutputs: SchematicOutput[] = [];
  const outLetters = ['X', 'Y', 'Z', 'W', 'S4', 'S5', 'S6', 'S7', 'BZ'];
  for (const oj of OUTPUT_JACK_IDS) {
    if (wiredJackIds.has(oj.id)) {
      activeOutputs.push({
        id: oj.id,
        netRoot: uf.find(oj.id),
        defaultLabel: outLetters[activeOutputs.length] ?? `S${activeOutputs.length + 1}`,
        jackName: oj.name,
        x: 0,
        y: 0,
      });
    }
  }

  // Backward reachability from outputs to pick only active gates in the circuit
  const reachableGateIds = new Set<string>();
  const visitedNets = new Set<string>();
  const queue: string[] = [];

  if (activeOutputs.length > 0) {
    for (const o of activeOutputs) {
      queue.push(o.netRoot);
    }
    while (queue.length > 0) {
      const net = queue.shift()!;
      if (visitedNets.has(net)) continue;
      visitedNets.add(net);
      const prod = netProducer.get(net);
      if (prod && !reachableGateIds.has(prod.gate.id)) {
        reachableGateIds.add(prod.gate.id);
        for (const inp of prod.gate.inputs) {
          queue.push(inp.netRoot);
        }
      }
    }
  } else {
    // Fallback: include all wired gates even if student hasn't wired an LED yet
    for (const g of allGates) {
      reachableGateIds.add(g.id);
    }
  }

  const activeGates = allGates.filter((g) => reachableGateIds.has(g.id));
  const activeGateMap = new Map(activeGates.map((g) => [g.id, g]));
  const activeProducer = new Map<string, { gate: SchematicGate; outIndex: number }>();
  for (const g of activeGates) {
    g.outputs.forEach((o, idx) => activeProducer.set(o.netRoot, { gate: g, outIndex: idx }));
  }

  // Collect all net roots needed by active gates and active outputs
  const neededInputNets = new Set<string>();
  for (const g of activeGates) {
    for (const inp of g.inputs) {
      if (!activeProducer.has(inp.netRoot)) {
        neededInputNets.add(inp.netRoot);
      }
    }
  }
  for (const o of activeOutputs) {
    if (!activeProducer.has(o.netRoot)) {
      neededInputNets.add(o.netRoot);
    }
  }

  // Match needed input nets to panel switches, clocks, or power rails
  const activeInputs: SchematicInput[] = [];
  const inputByNet = new Map<string, SchematicInput>();
  const inLetters = ['A', 'B', 'C', 'D', 'E'];

  for (const sw of SWITCH_JACKS) {
    const r = uf.find(sw.id);
    if (neededInputNets.has(r) && !inputByNet.has(r)) {
      const inp: SchematicInput = {
        id: sw.id,
        netRoot: r,
        defaultLabel: inLetters[activeInputs.filter((x) => x.switchIndex !== undefined).length] ?? sw.name,
        sourceName: sw.name,
        switchIndex: sw.idx,
        x: 0,
        y: 0,
      };
      activeInputs.push(inp);
      inputByNet.set(r, inp);
    }
  }

  for (const aux of AUX_INPUT_JACKS) {
    const r = uf.find(aux.id);
    if (neededInputNets.has(r) && !inputByNet.has(r)) {
      const inp: SchematicInput = {
        id: aux.id,
        netRoot: r,
        defaultLabel: aux.name,
        sourceName: aux.name,
        x: 0,
        y: 0,
      };
      activeInputs.push(inp);
      inputByNet.set(r, inp);
    }
  }

  // Check if any active gate input is tied directly to +5V or GND
  if (neededInputNets.has(vccRoot) && !inputByNet.has(vccRoot)) {
    const inp: SchematicInput = {
      id: 'panel:vcc',
      netRoot: vccRoot,
      defaultLabel: '+5V (1)',
      sourceName: '+5V',
      x: 0,
      y: 0,
    };
    activeInputs.push(inp);
    inputByNet.set(vccRoot, inp);
  }
  if ((neededInputNets.has(gndRoot) || neededInputNets.has(gnd2Root)) && !inputByNet.has(gndRoot)) {
    const r = neededInputNets.has(gndRoot) ? gndRoot : gnd2Root;
    const inp: SchematicInput = {
      id: 'panel:gnd',
      netRoot: r,
      defaultLabel: 'GND (0)',
      sourceName: 'GND',
      x: 0,
      y: 0,
    };
    activeInputs.push(inp);
    inputByNet.set(r, inp);
  }

  // ==================== TOPOLOGICAL LAYER ASSIGNMENT ====================
  // Break cycles cleanly by limiting relaxation iterations
  for (const g of activeGates) g.layer = 1;
  const maxIter = Math.max(1, activeGates.length + 1);
  for (let iter = 0; iter < maxIter; iter++) {
    let changed = false;
    for (const g of activeGates) {
      let bestLayer = 1;
      for (const inp of g.inputs) {
        const prod = activeProducer.get(inp.netRoot);
        if (prod && prod.gate.id !== g.id) {
          // Avoid runaway cycle inflation beyond activeGates.length
          const candidate = prod.gate.layer + 1;
          if (candidate <= activeGates.length && candidate > bestLayer) {
            bestLayer = candidate;
          }
        }
      }
      if (bestLayer > g.layer) {
        g.layer = bestLayer;
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Group gates by layer
  const maxGateLayer = activeGates.reduce((m, g) => Math.max(m, g.layer), 0);
  const layerMap = new Map<number, SchematicGate[]>();
  for (let l = 1; l <= maxGateLayer; l++) layerMap.set(l, []);
  for (const g of activeGates) {
    layerMap.get(g.layer)!.push(g);
  }

  // ==================== COORDINATE LAYOUT ====================
  const MARGIN_X = 76;
  const MARGIN_Y = 58;
  const COL_GAP = 165;
  const ROW_GAP = 92;

  // Assign initial Y positions for Inputs (Layer 0)
  const inputSpacing = Math.max(66, ROW_GAP * 0.85);
  const totalCols = maxGateLayer + (activeOutputs.length > 0 ? 1 : 0);

  // First pass: estimate column heights to vertically center each column nicely
  const maxNodesInAnyCol = Math.max(
    activeInputs.length,
    activeOutputs.length,
    ...Array.from(layerMap.values()).map((arr) => arr.length),
    1
  );
  const innerHeight = Math.max(220, maxNodesInAnyCol * ROW_GAP + 40);

  // Place inputs centered vertically
  const inBlockH = Math.max(0, (activeInputs.length - 1) * inputSpacing);
  const inStartY = MARGIN_Y + (innerHeight - inBlockH) / 2;
  activeInputs.forEach((inp, idx) => {
    inp.x = MARGIN_X;
    inp.y = inStartY + idx * inputSpacing;
  });

  // Helper to get current Y of any net source (for barycenter sorting)
  const getDriverY = (netRoot: string): number | null => {
    const inp = inputByNet.get(netRoot);
    if (inp) return inp.y;
    const prod = activeProducer.get(netRoot);
    if (prod && prod.gate.y > 0) {
      return getGatePinY(prod.gate, true, prod.outIndex);
    }
    return null;
  };

  // Place gates layer by layer using barycenter sorting to minimize crossings!
  for (let l = 1; l <= maxGateLayer; l++) {
    const list = layerMap.get(l)!;
    list.sort((a, b) => {
      const avgY = (g: SchematicGate) => {
        const ys = g.inputs
          .map((inp) => getDriverY(inp.netRoot))
          .filter((v): v is number => v !== null);
        if (ys.length === 0) return 9999;
        return ys.reduce((s, v) => s + v, 0) / ys.length;
      };
      return avgY(a) - avgY(b);
    });

    const colSpacing = list.some((g) => isBlockKind(g.kind)) ? 132 : ROW_GAP;
    const blockH = list.reduce((acc, g, i) => acc + g.height + (i > 0 ? colSpacing - g.height : 0), 0);
    let curY = MARGIN_Y + Math.max(0, (innerHeight - blockH) / 2);

    for (const g of list) {
      g.x = MARGIN_X + l * COL_GAP;
      g.y = curY;
      curY += colSpacing;
    }
  }

  // Place outputs sorted by their driver Y
  activeOutputs.sort((a, b) => (getDriverY(a.netRoot) ?? 0) - (getDriverY(b.netRoot) ?? 0));
  const outColX = MARGIN_X + (maxGateLayer + 1) * COL_GAP;
  activeOutputs.forEach((o, idx) => {
    const drvY = getDriverY(o.netRoot);
    o.x = outColX;
    if (drvY !== null && activeOutputs.length === 1) {
      o.y = drvY;
    } else {
      const outSpacing = Math.max(66, ROW_GAP * 0.85);
      const outBlockH = Math.max(0, (activeOutputs.length - 1) * outSpacing);
      const outStartY = MARGIN_Y + (innerHeight - outBlockH) / 2;
      o.y = outStartY + idx * outSpacing;
    }
  });

  // ==================== ORTHOGONAL MANHATTAN WIRE ROUTING ====================
  const routedWires: RoutedWire[] = [];

  // Collect all net roots that have a source and >= 1 sink
  interface Endpoint {
    x: number;
    y: number;
    layer: number;
  }
  const netSources = new Map<string, Endpoint>();
  const netSinks = new Map<string, Endpoint[]>();

  const addSink = (netRoot: string, ep: Endpoint) => {
    if (!netSinks.has(netRoot)) netSinks.set(netRoot, []);
    netSinks.get(netRoot)!.push(ep);
  };

  for (const inp of activeInputs) {
    netSources.set(inp.netRoot, { x: inp.x + 18, y: inp.y, layer: 0 });
  }
  for (const g of activeGates) {
    g.outputs.forEach((o, idx) => {
      netSources.set(o.netRoot, {
        x: g.x + g.width,
        y: getGatePinY(g, true, idx),
        layer: g.layer,
      });
    });
    g.inputs.forEach((inp, idx) => {
      addSink(inp.netRoot, {
        x: g.x,
        y: getGatePinY(g, false, idx),
        layer: g.layer,
      });
    });
  }
  for (const o of activeOutputs) {
    addSink(o.netRoot, { x: o.x, y: o.y, layer: maxGateLayer + 1 });
  }

  // Track channel lane counters so parallel vertical segments never collide
  const channelLeftLane = new Map<number, number>();
  const channelRightLane = new Map<number, number>();
  const usedBypassYs: number[] = [];
  let topBypassCount = 0;
  let botBypassCount = 0;
  let feedbackLane = 0;

  const isHorizontalClearOf = (y: number, gates: SchematicGate[], pad = 16): boolean =>
    gates.every((g) => y < g.y - pad || y > g.y + g.height + pad);

  const isBypassYFree = (y: number): boolean =>
    usedBypassYs.every((uy) => Math.abs(uy - y) >= 10);

  const channelSpan = (layer: number): { left: number; right: number } => {
    if (layer === 0) {
      return { left: MARGIN_X + 22, right: MARGIN_X + COL_GAP };
    }
    const gatesInLayer = layerMap.get(layer) ?? [];
    const maxW = gatesInLayer.reduce((m, g) => Math.max(m, g.width), 76);
    return {
      left: MARGIN_X + layer * COL_GAP + maxW,
      right: MARGIN_X + (layer + 1) * COL_GAP,
    };
  };

  const allocLeftX = (layer: number, srcX: number): number => {
    const idx = channelLeftLane.get(layer) ?? 0;
    channelLeftLane.set(layer, idx + 1);
    const { left, right } = channelSpan(layer);
    const start = Math.max(left, srcX) + 18;
    const maxAllowed = right - 28;
    return Math.min(maxAllowed, start + idx * 12);
  };

  const allocRightX = (layer: number, sinkX: number): number => {
    const idx = channelRightLane.get(layer) ?? 0;
    channelRightLane.set(layer, idx + 1);
    const { left } = channelSpan(layer);
    const start = sinkX - 18;
    const minAllowed = left + 28;
    return Math.max(minAllowed, start - idx * 12);
  };

  for (const [netRoot, src] of netSources.entries()) {
    const sinks = netSinks.get(netRoot);
    if (!sinks || sinks.length === 0) continue;

    const forwardSinks = sinks.filter((s) => s.x > src.x + 10);
    const feedbackSinks = sinks.filter((s) => s.x <= src.x + 10);

    if (forwardSinks.length > 0) {
      // Check if we need a shared source trunk (for fanout > 1 or non-straight adjacent wires)
      const trunkX = allocLeftX(src.layer, src.x);
      const hasMultipleForward = forwardSinks.length > 1;
      let placedSourceJunction = false;

      forwardSinks.forEach((sink, idx) => {
        const skipsLayers = sink.layer > src.layer + 1;
        const midGates = skipsLayers
          ? activeGates.filter((g) => g.layer > src.layer && g.layer < sink.layer)
          : [];

        // Check whether a direct horizontal run at sink.y collides with any intermediate gate
        const sinkYBlocked = skipsLayers && !isHorizontalClearOf(sink.y, midGates);

        let pts: Array<{ x: number; y: number }>;

        if (!sinkYBlocked) {
          // Clean direct or Z-shaped orthogonal path (no intermediate gates in the way)
          if (Math.abs(sink.y - src.y) < 1 && !hasMultipleForward) {
            pts = [
              { x: src.x, y: src.y },
              { x: sink.x, y: sink.y },
            ];
          } else {
            pts = [
              { x: src.x, y: src.y },
              { x: trunkX, y: src.y },
              { x: trunkX, y: sink.y },
              { x: sink.x, y: sink.y },
            ];
          }
        } else {
          // Obstacle-avoiding corridor routing around intermediate gates!
          const destX = allocRightX(sink.layer - 1, sink.x);

          // Prefer running straight at src.y if src.y is already completely clear of midGates
          let bypassY: number;
          if (isHorizontalClearOf(src.y, midGates, 16) && isBypassYFree(src.y)) {
            bypassY = src.y;
          } else {
            const minTop = Math.min(...midGates.map((g) => g.y));
            const maxBot = Math.max(...midGates.map((g) => g.y + g.height));
            const midCenter = (minTop + maxBot) / 2;
            const preferTop = src.y < midCenter;

            if (preferTop) {
              topBypassCount++;
              bypassY = minTop - 22 - (topBypassCount - 1) * 14;
              while (!isBypassYFree(bypassY)) bypassY -= 14;
            } else {
              botBypassCount++;
              bypassY = maxBot + 22 + (botBypassCount - 1) * 14;
              while (!isBypassYFree(bypassY)) bypassY += 14;
            }
          }
          usedBypassYs.push(bypassY);

          if (Math.abs(bypassY - src.y) < 1 && !hasMultipleForward) {
            // Ultra-clean 4-point L-bypass straight under/over intermediate gates!
            pts = [
              { x: src.x, y: src.y },
              { x: destX, y: src.y },
              { x: destX, y: sink.y },
              { x: sink.x, y: sink.y },
            ];
          } else {
            pts = [
              { x: src.x, y: src.y },
              { x: trunkX, y: src.y },
              { x: trunkX, y: bypassY },
              { x: destX, y: bypassY },
              { x: destX, y: sink.y },
              { x: sink.x, y: sink.y },
            ];
          }
        }

        const junctions: Array<{ x: number; y: number }> = [];
        if (hasMultipleForward && !placedSourceJunction) {
          junctions.push({ x: trunkX, y: src.y });
          placedSourceJunction = true;
        }

        routedWires.push({
          id: `rw-${netRoot}-f-${idx}`,
          netRoot,
          points: pts,
          junctions,
        });
      });
    }

    // Route feedback edges neatly around the bottom margin
    feedbackSinks.forEach((sink, idx) => {
      feedbackLane++;
      const lowestY = Math.max(
        MARGIN_Y + innerHeight,
        ...usedBypassYs,
        ...activeGates.map((g) => g.y + g.height)
      );
      const loopY = lowestY + 20 + feedbackLane * 14;
      const outX = src.x + 16 + (feedbackLane % 3) * 8;
      const inX = sink.x - 18 - (feedbackLane % 3) * 8;
      routedWires.push({
        id: `rw-${netRoot}-b-${idx}`,
        netRoot,
        points: [
          { x: src.x, y: src.y },
          { x: outX, y: src.y },
          { x: outX, y: loopY },
          { x: inX, y: loopY },
          { x: inX, y: sink.y },
          { x: sink.x, y: sink.y },
        ],
        junctions: forwardSinks.length > 0 ? [{ x: src.x + 6, y: src.y }] : [],
        isFeedback: true,
      });
    });
  }

  // Normalize vertical bounds if any top bypass went near y=0, and compute exact SVG bounding box
  const allWireYs = routedWires.flatMap((w) => w.points.map((p) => p.y));
  const minContentY = Math.min(
    MARGIN_Y,
    ...allWireYs,
    ...activeGates.map((g) => g.y - 18),
    ...activeInputs.map((i) => i.y - 18)
  );
  if (minContentY < 28) {
    const shiftY = 28 - minContentY;
    activeInputs.forEach((i) => (i.y += shiftY));
    activeGates.forEach((g) => (g.y += shiftY));
    activeOutputs.forEach((o) => (o.y += shiftY));
    routedWires.forEach((w) => {
      w.points.forEach((p) => (p.y += shiftY));
      w.junctions.forEach((j) => (j.y += shiftY));
    });
  }

  const maxContentY = Math.max(
    MARGIN_Y + innerHeight,
    ...routedWires.flatMap((w) => w.points.map((p) => p.y)),
    ...activeGates.map((g) => g.y + g.height + 16),
    ...activeInputs.map((i) => i.y + 24)
  );
  const width = Math.max(540, MARGIN_X * 2 + Math.max(1, totalCols) * COL_GAP + 60);
  const height = Math.max(260, maxContentY + 34);

  const hasDff = activeGates.some((g) => isBlockKind(g.kind));
  const sequentialChips = [...new Set(activeGates.filter((g) => isBlockKind(g.kind)).map((g) => g.icType))];
  const hasGateFeedback = loopSim.hasFeedbackLoop;
  const hasSequential = hasDff || hasGateFeedback;
  const warnings: string[] = [];
  if (hasGateFeedback) {
    warnings.push(
      'Há realimentação entre portas lógicas (a saída volta para a entrada): o circuito é sequencial (latch) ou oscilador, por isso a tabela verdade combinacional foi desativada.'
    );
  }
  if (activeGates.length === 0 && activeOutputs.length === 0) {
    warnings.push(
      'Nenhuma porta lógica conectada a saídas foi detectada. Ligue chaves e portas lógicas aos LEDs do painel (D, C, B, A) para gerar o esquemático completo.'
    );
  }
  if (ics.some((i) => i.burned)) {
    warnings.push('Um ou mais CIs estão queimados e foram omitidos do esquemático até serem trocados.');
  }

  return {
    inputs: activeInputs,
    gates: activeGates,
    outputs: activeOutputs,
    wires: routedWires,
    width,
    height,
    hasSequential,
    hasDff,
    sequentialChips,
    hasGateFeedback,
    warnings,
  };
}

/**
 * Derives a clean textbook Boolean expression from truth table output column.
 */
function deriveBooleanExpression(
  inputLabels: string[],
  rows: TruthTableRow[],
  outIdx: number,
  outLabel: string
): string {
  const n = inputLabels.length;
  const bits = rows.map((r) => r.outputBits[outIdx]);
  if (bits.some((b) => b === 'X')) return `${outLabel} = (Indefinido / Curto)`;

  const ones = rows.filter((_, i) => bits[i] === 1);
  if (ones.length === 0) return `${outLabel} = 0`;
  if (ones.length === rows.length) return `${outLabel} = 1`;

  // Nice textbook simplifications for 1 and 2 inputs
  const sig = bits.join('');
  if (n === 1) {
    const A = inputLabels[0];
    if (sig === '01') return `${outLabel} = ${A}`;
    if (sig === '10') return `${outLabel} = ${A}̅`;
  }
  if (n === 2) {
    const [A, B] = inputLabels;
    const known2: Record<string, string> = {
      '0001': `${A} · ${B}`,
      '0111': `${A} + ${B}`,
      '0110': `${A} ⊕ ${B}`,
      '1110': `(${A} · ${B})̅`,
      '1000': `(${A} + ${B})̅`,
      '1001': `(${A} ⊕ ${B})̅`,
      '0011': `${A}`,
      '1100': `${A}̅`,
      '0101': `${B}`,
      '1010': `${B}̅`,
    };
    if (known2[sig]) return `${outLabel} = ${known2[sig]}`;
  }

  // Canonical Sum of Products (SOP) for 3..5 inputs (show compact form if <= 8 minterms)
  if (ones.length <= 8) {
    const terms = ones.map((r) =>
      r.inputBits
        .map((b, i) => (b === 1 ? inputLabels[i] : `${inputLabels[i]}̅`))
        .join('·')
    );
    return `${outLabel} = ${terms.join(' + ')}`;
  }

  const mintermIndices = rows
    .map((r, i) => (r.outputBits[outIdx] === 1 ? i : -1))
    .filter((i) => i >= 0);
  return `${outLabel} = Σm(${mintermIndices.join(', ')})`;
}

/**
 * Quine-McCluskey: minimal sum-of-products cover of the given minterms.
 * Returns implicants as { value, dc } where `dc` has a 1 on every "don't care" bit.
 * Exact for the sizes used here (up to 5 inputs).
 */
export function minimizeSop(n: number, minterms: number[]): Array<{ value: number; dc: number }> {
  if (minterms.length === 0) return [];
  type Imp = { value: number; dc: number; covers: number[] };
  const popcount = (x: number) => {
    let c = 0;
    while (x) {
      c += x & 1;
      x >>>= 1;
    }
    return c;
  };

  // 1) Combine implicants that differ in exactly one bit until nothing combines
  let current: Imp[] = minterms.map((m) => ({ value: m, dc: 0, covers: [m] }));
  const primes: Imp[] = [];
  while (current.length > 0) {
    const used = new Set<number>();
    const next = new Map<string, Imp>();
    for (let i = 0; i < current.length; i++) {
      for (let j = i + 1; j < current.length; j++) {
        const a = current[i];
        const b = current[j];
        if (a.dc !== b.dc) continue;
        const diff = a.value ^ b.value;
        if (popcount(diff) !== 1) continue;
        used.add(i);
        used.add(j);
        const value = a.value & ~diff;
        const dc = a.dc | diff;
        const key = `${value}/${dc}`;
        if (!next.has(key)) {
          next.set(key, { value, dc, covers: [...new Set([...a.covers, ...b.covers])].sort((x, y) => x - y) });
        }
      }
    }
    current.forEach((imp, i) => {
      if (!used.has(i)) primes.push(imp);
    });
    current = [...next.values()];
  }

  // 2) Smallest set of prime implicants covering every minterm (fewest terms, then fewest literals)
  const literals = (imp: Imp) => n - popcount(imp.dc);
  let best: Imp[] | null = null;
  const cost = (set: Imp[]) => set.length * 100 + set.reduce((acc, imp) => acc + literals(imp), 0);
  const search = (remaining: number[], chosen: Imp[]) => {
    if (best && cost(chosen) >= cost(best)) return;
    if (remaining.length === 0) {
      best = [...chosen];
      return;
    }
    // Branch on the minterm with fewest options
    let pivot = remaining[0];
    let options = primes.filter((p) => p.covers.includes(pivot));
    for (const m of remaining) {
      const opts = primes.filter((p) => p.covers.includes(m));
      if (opts.length < options.length) {
        pivot = m;
        options = opts;
      }
    }
    for (const p of options) {
      search(
        remaining.filter((m) => !p.covers.includes(m)),
        [...chosen, p]
      );
    }
  };
  search([...minterms], []);
  return (best ?? primes).map(({ value, dc }) => ({ value, dc }));
}

function deriveMinimalExpression(
  inputLabels: string[],
  rows: TruthTableRow[],
  outIdx: number,
  outLabel: string
): string {
  const n = inputLabels.length;
  const bits = rows.map((r) => r.outputBits[outIdx]);
  if (bits.some((b) => b === 'X')) return `${outLabel} = (Indefinido / Curto)`;
  const minterms = bits.map((b, i) => (b === 1 ? i : -1)).filter((i) => i >= 0);
  if (minterms.length === 0) return `${outLabel} = 0`;
  if (minterms.length === rows.length) return `${outLabel} = 1`;
  const terms = minimizeSop(n, minterms).map(({ value, dc }) => {
    const lits: string[] = [];
    for (let i = 0; i < n; i++) {
      const bit = n - 1 - i; // first input (A) is the MSB
      if ((dc >> bit) & 1) continue;
      lits.push((value >> bit) & 1 ? inputLabels[i] : `${inputLabels[i]}̅`);
    }
    return lits.length > 0 ? lits.join('·') : '1';
  });
  return `${outLabel} = ${terms.join(' + ')}`;
}

export function generateTruthTable(
  ics: PlacedIc[],
  wires: Wire[],
  controls: LabControlsState,
  schematic: SchematicGraph,
  customInputLabels?: Record<string, string>,
  customOutputLabels?: Record<string, string>
): TruthTableData {
  const switchInputs = schematic.inputs.filter((i) => i.switchIndex !== undefined);
  const inputIds = switchInputs.map((i) => i.id);
  const inputDefaultLabels = switchInputs.map((i) => customInputLabels?.[i.id] || i.defaultLabel);
  const inputSwitchIndices = switchInputs.map((i) => i.switchIndex!);

  const outputs = schematic.outputs;
  const outputIds = outputs.map((o) => o.id);
  const outputDefaultLabels = outputs.map((o) => customOutputLabels?.[o.id] || o.defaultLabel);
  const outputJackNames = outputs.map((o) => o.jackName);

  const rows: TruthTableRow[] = [];

  if (switchInputs.length > 0 && outputs.length > 0 && !schematic.hasSequential) {
    const totalRows = 1 << switchInputs.length;

    for (let mask = 0; mask < totalRows; mask++) {
      const testSwitches: [boolean, boolean, boolean, boolean, boolean] = [...controls.switches];
      const inputBits: Array<0 | 1> = [];

      for (let i = 0; i < switchInputs.length; i++) {
        // MSB is first input (A), LSB is last input
        const bit = ((mask >> (switchInputs.length - 1 - i)) & 1) as 0 | 1;
        inputBits.push(bit);
        testSwitches[inputSwitchIndices[i]] = bit === 1;
      }

      const testCtrl: LabControlsState = {
        ...controls,
        powerOn: true,
        switches: testSwitches,
      };
      const sim = simulateCircuit(ics, wires, testCtrl, new Map());

      // Read the logic level of the output net (not whether the LED is lit), so the
      // table is the same in CATHODE and ANODE modes.
      const outputBits: Array<0 | 1 | 'X'> = outputs.map((o) => {
        if (sim.overload || sim.oscillating) return 'X';
        const root = sim.holeGroupMap.get(o.id) ?? o.id;
        const lv = sim.nodeStates.get(root) ?? 'Z';
        if (lv === 'X') return 'X';
        return lv === 'H' ? 1 : 0;
      });

      const isCurrentState = inputSwitchIndices.every(
        (swIdx, i) => (controls.switches[swIdx] ? 1 : 0) === inputBits[i]
      );

      rows.push({ inputBits, outputBits, isCurrentState });
    }
  }

  const expressions =
    rows.length > 0
      ? outputDefaultLabels.map((lbl, idx) =>
          deriveBooleanExpression(inputDefaultLabels, rows, idx, lbl)
        )
      : [];

  // Same text as the textbook expression when they only differ by spacing, so the UI
  // shows the minimal form only when it adds something
  const minimalExpressions =
    rows.length > 0
      ? outputDefaultLabels.map((lbl, idx) => {
          const minimal = deriveMinimalExpression(inputDefaultLabels, rows, idx, lbl);
          const textbook = expressions[idx];
          return minimal.replace(/\s/g, '') === textbook.replace(/\s/g, '') ? textbook : minimal;
        })
      : [];

  return {
    inputIds,
    inputDefaultLabels,
    inputSwitchIndices,
    outputIds,
    outputDefaultLabels,
    outputJackNames,
    rows,
    expressions,
    minimalExpressions,
    isSequential: schematic.hasSequential,
    sequentialByGates: schematic.hasGateFeedback && !schematic.hasDff,
    sequentialChips: schematic.sequentialChips,
  };
}
