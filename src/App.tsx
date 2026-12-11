import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  Cable,
  Cpu,
  Download,
  Eraser,
  Eye,
  Flame,
  FolderOpen,
  GitBranch,
  HelpCircle,
  Pause,
  Play,
  RefreshCw,
  Star,
  StepForward,
  Trash2,
  Undo2,
  Upload,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { DatasheetModal } from './components/DatasheetModal';
import { Ed1000bUnit, InteractionMode, WireStyle } from './components/Ed1000bUnit';
import { GITHUB_REPO_URL, GuidedTour } from './components/GuidedTour';
import { LogicAnalyzer } from './components/LogicAnalyzer';
import { SchematicModal } from './components/SchematicModal';
import {
  RAIL_HOLE_COLS,
  getElectricalGroup,
  getNodeFriendlyName,
} from './sim/boardLayout';
import { simulateCircuit } from './sim/engine';
import { IC_CATALOG, IC_LIST, getPowerPins } from './sim/icCatalog';
import { CIRCUIT_PRESETS } from './sim/presets';
import {
  IcType,
  LabControlsState,
  LogicLevel,
  PlacedIc,
  SequentialState,
  SimulationResult,
  Wire,
  WireColor,
} from './sim/types';

/** What the circuit "remembers" between simulations: flip-flops and gate outputs (latches). */
interface SimMemory {
  ff: Map<string, SequentialState>; // 7474 flip-flops and 7490 counters
  gates: Map<string, 0 | 1>;
}
const EMPTY_MEMORY: SimMemory = { ff: new Map(), gates: new Map() };

function sameMemory(mem: SimMemory, res: SimulationResult): boolean {
  if (mem.gates.size !== res.nextGateOutputs.size || mem.ff.size !== res.nextFlipFlopStates.size) return false;
  for (const [k, v] of res.nextGateOutputs) if (mem.gates.get(k) !== v) return false;
  for (const [k, v] of res.nextFlipFlopStates) {
    const o = mem.ff.get(k) as Record<string, unknown> | undefined;
    if (!o) return false;
    const n = v as unknown as Record<string, unknown>;
    const keys = new Set([...Object.keys(o), ...Object.keys(n)]);
    for (const key of keys) if (o[key] !== n[key]) return false;
  }
  return true;
}

const newPowerUpSeed = () => Math.floor(Math.random() * 1_000_000_000);

const WIRE_COLORS: Array<{ color: WireColor; name: string }> = [
  { color: '#ef4444', name: 'Vermelho (+5V)' },
  { color: '#1e293b', name: 'Preto (GND)' },
  { color: '#22c55e', name: 'Verde' },
  { color: '#eab308', name: 'Amarelo' },
  { color: '#3b82f6', name: 'Azul' },
  { color: '#f97316', name: 'Laranja' },
  { color: '#a855f7', name: 'Roxo' },
  { color: '#e2e8f0', name: 'Branco' },
];

const STORAGE_KEY = 'ed1000b_saved_circuit_v1';
const TOUR_SEEN_KEY = 'ed1000b_tour_seen_v1';
const WIRE_STYLE_KEY = 'ed1000b_wire_style_v1';

interface HistorySnapshot {
  ics: PlacedIc[];
  wires: Wire[];
}

function nearestRailCol(col: number): number {
  let best = RAIL_HOLE_COLS[0];
  let bestDist = Math.abs(col - best);
  for (const rc of RAIL_HOLE_COLS) {
    const d = Math.abs(col - rc);
    if (d < bestDist) {
      bestDist = d;
      best = rc;
    }
  }
  return best;
}

export default function App() {
  const initialPreset = CIRCUIT_PRESETS[0];

  const [ics, setIcs] = useState<PlacedIc[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.ics)) return parsed.ics;
      }
    } catch {
      // ignore
    }
    return initialPreset.ics;
  });

  const [wires, setWires] = useState<Wire[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.wires)) return parsed.wires;
      }
    } catch {
      // ignore
    }
    return initialPreset.wires;
  });

  const [history, setHistory] = useState<HistorySnapshot[]>([]);
  const [activePresetId, setActivePresetId] = useState<string>('lab-photo');

  const [controls, setControls] = useState<LabControlsState>({
    powerOn: true,
    switches: initialPreset.switches ?? [false, false, false, false, false],
    pulserPressed: false,
    momentaryPressed: false,
    leftCommonMode: 'CATHODE',
    rightCommonMode: 'CATHODE',
    pot10k: 0.5,
    pot500k: 0.5,
    clock1Hz: false,
    clock10Hz: false,
    clock100Hz: false,
    ac5v: false,
    ttlFloatingHigh: true,
    ffRandomPowerUp: false,
    powerUpSeed: newPowerUpSeed(),
  });

  const [clocksPaused, setClocksPaused] = useState(false);
  const [showAnalyzer, setShowAnalyzer] = useState(false);
  const [raceNotice, setRaceNotice] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [mode, setMode] = useState<InteractionMode>('wire');
  const [wireStyle, setWireStyle] = useState<WireStyle>(() => {
    try {
      const saved = localStorage.getItem(WIRE_STYLE_KEY);
      return saved === 'locked' ? 'locked' : 'free';
    } catch {
      return 'free';
    }
  });
  const [placingIcType, setPlacingIcType] = useState<IcType | null>(null);
  const [activeWireColor, setActiveWireColor] = useState<string>('#3b82f6');
  const [showPinouts, setShowPinouts] = useState(true);
  const [showLiveSignals, setShowLiveSignals] = useState(false);
  const [selectedIcId, setSelectedIcId] = useState<string | null>(null);
  const [selectedWireId, setSelectedWireId] = useState<string | null>(null);
  const [datasheetIc, setDatasheetIc] = useState<IcType | null>(null);
  const [showSchematicModal, setShowSchematicModal] = useState(false);
  const [showTour, setShowTour] = useState<boolean>(() => {
    try {
      return localStorage.getItem(TOUR_SEEN_KEY) !== '1';
    } catch {
      return false;
    }
  });

  const handleCloseTour = useCallback(() => {
    setShowTour(false);
    try {
      localStorage.setItem(TOUR_SEEN_KEY, '1');
    } catch {
      // ignore
    }
  }, []);
  const [hoverInfo, setHoverInfo] = useState<{ nodeId: string | null; icPin: string | null }>({
    nodeId: null,
    icPin: null,
  });

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  // Flip-flop states and last gate outputs (`${ic.id}:${pin}`), so 7474s and latches built
  // from gates keep their state. Kept in React state: the simulation below is a pure
  // function of (circuit, controls, memory) and the new memory is committed in an effect.
  const [simMemory, setSimMemory] = useState<SimMemory>(EMPTY_MEMORY);
  const forgetIcMemory = useCallback((icId: string) => {
    setSimMemory((mem) => {
      const ff = new Map(mem.ff);
      ff.delete(icId);
      const gates = new Map([...mem.gates].filter(([key]) => !key.startsWith(`${icId}:`)));
      return { ff, gates };
    });
  }, []);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const oscRef = useRef<OscillatorNode | null>(null);

  // Persist circuit to localStorage automatically
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ics, wires }));
    } catch {
      // ignore storage quota
    }
  }, [ics, wires]);

  useEffect(() => {
    try {
      localStorage.setItem(WIRE_STYLE_KEY, wireStyle);
    } catch {
      // ignore
    }
  }, [wireStyle]);

  // Run synchronous circuit simulation (pure: no refs are changed during render)
  const sim = useMemo(
    () => simulateCircuit(ics, wires, controls, simMemory.ff, simMemory.gates),
    [ics, wires, controls, simMemory]
  );

  // Commit what the circuit remembers (clock edges already seen, latch states).
  // Re-running with the committed memory gives the same outputs, so this settles in one step.
  useEffect(() => {
    setSimMemory((mem) =>
      sameMemory(mem, sim) ? mem : { ff: sim.nextFlipFlopStates, gates: sim.nextGateOutputs }
    );
  }, [sim]);

  // Race condition notice stays until dismissed or the circuit changes
  useEffect(() => {
    if (sim.raceCondition) setRaceNotice(true);
  }, [sim.raceCondition]);
  useEffect(() => {
    setRaceNotice(false);
  }, [ics, wires]);

  // Play brief electrical short "zap" sound when an IC burns
  const playBurnZap = useCallback(() => {
    if (!soundEnabled) return;
    try {
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioContext();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(320, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(55, ctx.currentTime + 0.28);
      gain.gain.setValueAtTime(0.09, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.31);
    } catch {
      // ignore audio blocked
    }
  }, [soundEnabled]);

  // Permanently mark any newly shorted ICs as burned (until replaced!)
  useEffect(() => {
    if (sim.newlyBurnedIcs.size === 0) return;
    playBurnZap();
    const firstBurnedId = sim.newlyBurnedIcs.keys().next().value as string | undefined;
    setIcs((prev) =>
      prev.map((ic) => {
        const reason = sim.newlyBurnedIcs.get(ic.id);
        if (!reason || ic.burned) return ic;
        return { ...ic, burned: true, burnReason: reason };
      })
    );
    if (firstBurnedId) {
      setSelectedIcId(firstBurnedId);
    }
  }, [sim.newlyBurnedIcs, playBurnZap]);

  // Detect which fast clocks are actually wired to save CPU
  const wiredFastClocks = useMemo(() => {
    let has10 = false;
    let has100 = false;
    let hasAc = false;
    for (const w of wires) {
      if (w.from === 'panel:clk10' || w.to === 'panel:clk10') has10 = true;
      if (w.from === 'panel:clk100' || w.to === 'panel:clk100') has100 = true;
      if (w.from === 'panel:ac5v' || w.to === 'panel:ac5v') hasAc = true;
    }
    return { has10, has100, hasAc };
  }, [wires]);

  // 1Hz clock generator (always ticks when power is ON and not paused)
  useEffect(() => {
    if (!controls.powerOn || clocksPaused) return;
    const id = window.setInterval(() => {
      setControls((prev) => ({ ...prev, clock1Hz: !prev.clock1Hz }));
    }, 500);
    return () => window.clearInterval(id);
  }, [controls.powerOn, clocksPaused]);

  // 10Hz clock generator (ticks when connected)
  useEffect(() => {
    if (!controls.powerOn || clocksPaused || !wiredFastClocks.has10) return;
    const id = window.setInterval(() => {
      setControls((prev) => ({ ...prev, clock10Hz: !prev.clock10Hz }));
    }, 50);
    return () => window.clearInterval(id);
  }, [controls.powerOn, clocksPaused, wiredFastClocks.has10]);

  // 100Hz / AC5V fast clock generator (ticks smoothly at 20ms when connected)
  useEffect(() => {
    if (!controls.powerOn || clocksPaused || (!wiredFastClocks.has100 && !wiredFastClocks.hasAc)) return;
    const id = window.setInterval(() => {
      setControls((prev) => ({
        ...prev,
        clock100Hz: wiredFastClocks.has100 ? !prev.clock100Hz : prev.clock100Hz,
        ac5v: wiredFastClocks.hasAc ? !prev.ac5v : prev.ac5v,
      }));
    }, 20);
    return () => window.clearInterval(id);
  }, [controls.powerOn, clocksPaused, wiredFastClocks.has100, wiredFastClocks.hasAc]);

  // Web Audio API Piezo Buzzer
  useEffect(() => {
    const shouldBeep = soundEnabled && controls.powerOn && sim.buzzerActive;
    if (shouldBeep) {
      try {
        if (!audioCtxRef.current) {
          audioCtxRef.current = new AudioContext();
        }
        const ctx = audioCtxRef.current;
        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
        if (!oscRef.current) {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'square';
          osc.frequency.value = 1800;
          gain.gain.value = 0.04;
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start();
          oscRef.current = osc;
        }
      } catch {
        // ignore audio blocked
      }
    } else if (oscRef.current) {
      try {
        oscRef.current.stop();
        oscRef.current.disconnect();
      } catch {
        // ignore
      }
      oscRef.current = null;
    }
    return () => {
      // cleanup on unmount only handled separately
    };
  }, [soundEnabled, controls.powerOn, sim.buzzerActive]);

  useEffect(() => {
    return () => {
      if (oscRef.current) {
        try {
          oscRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  const pushHistory = useCallback(() => {
    setHistory((h) => [...h.slice(-29), { ics, wires }]);
  }, [ics, wires]);

  const handleUndo = useCallback(() => {
    setHistory((h) => {
      if (h.length === 0) return h;
      const last = h[h.length - 1];
      setIcs(last.ics);
      setWires(last.wires);
      return h.slice(0, -1);
    });
  }, []);

  const handleAddWire = useCallback(
    (from: string, to: string) => {
      pushHistory();
      setWires((prev) => [
        ...prev,
        {
          id: `w-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          from,
          to,
          color: activeWireColor,
        },
      ]);
    },
    [activeWireColor, pushHistory]
  );

  const handleDeleteWire = useCallback(
    (id: string) => {
      pushHistory();
      setWires((prev) => prev.filter((w) => w.id !== id));
      setSelectedWireId((cur) => (cur === id ? null : cur));
    },
    [pushHistory]
  );

  const handlePlaceIc = useCallback(
    (board: 0 | 1 | 2, startCol: number, type: IcType) => {
      pushHistory();
      const newIc: PlacedIc = {
        id: `ic-${type}-${Date.now().toString(36)}`,
        type,
        board,
        startCol,
      };
      setIcs((prev) => [...prev, newIc]);
      setMode('wire');
      setPlacingIcType(null);
      setSelectedIcId(newIc.id);
    },
    [pushHistory]
  );

  const handleDeleteIc = useCallback(
    (id: string) => {
      pushHistory();
      setIcs((prev) => prev.filter((ic) => ic.id !== id));
      setSelectedIcId((cur) => (cur === id ? null : cur));
    },
    [pushHistory]
  );

  const handleReplaceIc = useCallback(
    (id: string) => {
      pushHistory();
      forgetIcMemory(id);
      setIcs((prev) =>
        prev.map((ic) =>
          ic.id === id ? { ...ic, burned: false, burnReason: undefined } : ic
        )
      );
    },
    [pushHistory, forgetIcMemory]
  );

  const handleReplaceAllBurned = useCallback(() => {
    pushHistory();
    setIcs((prev) =>
      prev.map((ic) => {
        if (!ic.burned) return ic;
        forgetIcMemory(ic.id);
        return { ...ic, burned: false, burnReason: undefined };
      })
    );
  }, [pushHistory, forgetIcMemory]);

  const handleAutoPowerIc = useCallback(
    (ic: PlacedIc) => {
      const pwr = sim.icPowered.get(ic.id);
      const newWires: Wire[] = [];
      const topRailIdx = ic.board; // Board 0->Rail 0, Board 1->Rail 1, Board 2->Rail 2
      const botRailIdx = ic.board === 0 ? 1 : 2; // Board 0->Rail 1, Board 1->Rail 2, Board 2->Rail 2

      // Power pins come from the catalog (pins 14/7 for most chips, 5/10 for the 7490).
      // A pin on the top row goes to the rail above the board, a bottom-row pin to the rail below.
      const power = getPowerPins(ic.type);
      const powerWire = (pin: number, kind: 'vcc' | 'gnd'): Wire => {
        const isTop = pin >= 8;
        const col = ic.startCol + (isTop ? 14 - pin : pin - 1);
        const row = isTop ? 'a' : ic.board === 2 ? 'f' : 'j';
        const rail = isTop ? topRailIdx : botRailIdx;
        return {
          id: `auto-${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          from: `bb:${ic.board}:${row}:${col}`,
          to: `rail:${rail}:${kind}:${nearestRailCol(col)}`,
          color: kind === 'vcc' ? '#ef4444' : '#1e293b',
        };
      };
      if (!pwr?.vccOk) newWires.push(powerWire(power.vcc, 'vcc'));
      if (!pwr?.gndOk) newWires.push(powerWire(power.gnd, 'gnd'));

      if (newWires.length > 0) {
        pushHistory();
        setWires((prev) => [...prev, ...newWires]);
      }
    },
    [pushHistory, sim.icPowered]
  );

  const handleLoadPreset = (presetId: string) => {
    const preset = CIRCUIT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    pushHistory();
    setSimMemory(EMPTY_MEMORY);
    setIcs(preset.ics);
    setWires(preset.wires);
    setActivePresetId(preset.id);
    setSelectedIcId(null);
    setSelectedWireId(null);
    setMode('wire');
    setPlacingIcType(null);
    if (preset.switches) {
      setControls((prev) => ({
        ...prev,
        powerOn: true,
        powerUpSeed: prev.powerOn ? prev.powerUpSeed : newPowerUpSeed(),
        switches: [...preset.switches!] as [boolean, boolean, boolean, boolean, boolean],
      }));
    }
  };

  const handleExportJson = () => {
    const payload = JSON.stringify({ name: 'Circuito ED-1000B', ics, wires }, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'circuito-ed1000b.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (Array.isArray(parsed.ics) && Array.isArray(parsed.wires)) {
          pushHistory();
          setSimMemory(EMPTY_MEMORY);
          setIcs(parsed.ics);
          setWires(parsed.wires);
          setActivePresetId('custom');
        }
      } catch {
        alert('Arquivo JSON inválido.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // Step mode: with the clocks paused, each click makes ONE clock edge (all clock outputs together)
  const handleClockStep = useCallback(() => {
    setControls((prev) => {
      const level = !prev.clock1Hz;
      return { ...prev, clock1Hz: level, clock10Hz: level, clock100Hz: level, ac5v: level };
    });
  }, []);

  // Keyboard shortcuts (1..5 switches, Space pulser, N clock step, Delete selected, Ctrl+Z undo, W/E tools, Esc cancel)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showTour) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;

      if (e.key >= '1' && e.key <= '5') {
        const idx = Number(e.key) - 1;
        setControls((prev) => {
          const next = [...prev.switches] as [boolean, boolean, boolean, boolean, boolean];
          next[idx] = !next[idx];
          return { ...prev, switches: next };
        });
      } else if (e.code === 'Space') {
        e.preventDefault();
        setControls((prev) => (prev.pulserPressed ? prev : { ...prev, pulserPressed: true }));
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedWireId) handleDeleteWire(selectedWireId);
        else if (selectedIcId) handleDeleteIc(selectedIcId);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
      } else if (e.key === 'Escape') {
        setMode('wire');
        setPlacingIcType(null);
        setSelectedIcId(null);
        setSelectedWireId(null);
        setDatasheetIc(null);
        setShowSchematicModal(false);
      } else if (e.key.toLowerCase() === 'w') {
        setMode('wire');
        setPlacingIcType(null);
      } else if (e.key.toLowerCase() === 'e') {
        setMode('erase');
        setPlacingIcType(null);
      } else if (e.key.toLowerCase() === 'n' && clocksPaused) {
        handleClockStep();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setControls((prev) => ({ ...prev, pulserPressed: false }));
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [showTour, selectedIcId, selectedWireId, handleDeleteIc, handleDeleteWire, handleUndo, clocksPaused, handleClockStep]);

  const selectedIc = useMemo(
    () => ics.find((i) => i.id === selectedIcId) ?? null,
    [ics, selectedIcId]
  );

  const burnedIcs = useMemo(() => ics.filter((i) => i.burned), [ics]);

  // Hovered probe logic state
  const hoveredLogicLevel: LogicLevel | null = useMemo(() => {
    if (!hoverInfo.nodeId) return null;
    const grp = getElectricalGroup(hoverInfo.nodeId);
    const root = sim.holeGroupMap.get(grp);
    if (!root) return 'Z';
    return sim.nodeStates.get(root) ?? 'Z';
  }, [hoverInfo.nodeId, sim]);

  const currentPresetObj = CIRCUIT_PRESETS.find((p) => p.id === activePresetId);

  return (
    <div className="app-shell">
      {/* ==================== LEFT CONTROL SIDEBAR ==================== */}
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="brand">
            <div className="brand-dot" />
            <div>
              <h1>ED-1000B Lab</h1>
              <span>Circuitos Digitais</span>
            </div>
          </div>
          <div className="brand-links">
            <button
              className="tool-btn compact tour-trigger-btn"
              onClick={() => setShowTour(true)}
              title="Abrir tutorial guiado do simulador"
            >
              <HelpCircle size={14} />
              <span>Tutorial</span>
            </button>
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="tool-btn compact github-star-btn"
              data-tour="github-star"
              title="Ver projeto no GitHub e deixar uma estrela ⭐"
            >
              <Star size={13} className="star-icon" />
              <span>GitHub</span>
            </a>
          </div>
        </div>

        {/* Presets Selector */}
        <div className="sb-section" data-tour="presets">
          <div className="sb-label">
            <FolderOpen size={13} />
            <span>Montagem (Preset)</span>
          </div>
          <select
            className="preset-select full-width"
            value={activePresetId}
            onChange={(e) => handleLoadPreset(e.target.value)}
            title="Carregar montagem pronta"
          >
            {CIRCUIT_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
            {activePresetId === 'custom' && <option value="custom">Circuito Importado</option>}
          </select>
        </div>

        {/* Wiring Tools & Wire Color Palette */}
        <div className="sb-section" data-tour="wiring-tools">
          <div className="sb-label">
            <Cable size={13} />
            <span>Fios & Ferramentas</span>
          </div>
          <div className="sb-row">
            <button
              className={`tool-btn flex-1 ${mode === 'wire' ? 'active' : ''}`}
              onClick={() => {
                setMode('wire');
                setPlacingIcType(null);
              }}
              title="Modo Fio Jumper (Tecla W) — Clique em dois pontos para conectar"
            >
              <Cable size={14} />
              <span>Fio</span>
            </button>

            <button
              className={`tool-btn flex-1 danger-hover ${mode === 'erase' ? 'active-danger' : ''}`}
              onClick={() => {
                setMode('erase');
                setPlacingIcType(null);
              }}
              title="Modo Borracha (Tecla E) — Clique em fios ou CIs para remover"
            >
              <Eraser size={14} />
              <span>Remover</span>
            </button>

            <button
              className="tool-btn icon-only"
              onClick={handleUndo}
              disabled={history.length === 0}
              title="Desfazer (Ctrl+Z)"
            >
              <Undo2 size={14} />
            </button>
          </div>

          <div className="color-palette sidebar-palette" title="Cor do fio jumper">
            {WIRE_COLORS.map((wc) => (
              <button
                key={wc.color}
                className={`color-swatch ${activeWireColor === wc.color ? 'selected' : ''}`}
                style={{ backgroundColor: wc.color }}
                title={wc.name}
                onClick={() => {
                  setActiveWireColor(wc.color);
                  setMode('wire');
                  setPlacingIcType(null);
                }}
              />
            ))}
          </div>

          <div className="wire-style-switch" title="Alternar entre fios curvos livres ou retos ortogonais (desviando dos furos)">
            <button
              className={`ws-btn ${wireStyle === 'free' ? 'active' : ''}`}
              onClick={() => setWireStyle('free')}
            >
              〜 Livre
            </button>
            <button
              className={`ws-btn ${wireStyle === 'locked' ? 'active' : ''}`}
              onClick={() => setWireStyle('locked')}
            >
              ┐ Travado
            </button>
          </div>
        </div>

        {/* IC Tray (The 6 Wall ICs) */}
        <div className="sb-section" data-tour="ic-tray">
          <div className="sb-label">
            <Cpu size={13} />
            <span>CIs do Lab (Clique p/ inserir)</span>
          </div>

          <div className="ic-grid">
            {IC_LIST.map((type) => {
              const def = IC_CATALOG[type];
              const isPlacing = mode === 'place-ic' && placingIcType === type;
              return (
                <div key={type} className={`ic-pill ${isPlacing ? 'placing' : ''}`}>
                  <button
                    className="ic-pill-main"
                    onClick={() => {
                      if (isPlacing) {
                        setMode('wire');
                        setPlacingIcType(null);
                      } else {
                        setMode('place-ic');
                        setPlacingIcType(type);
                        setSelectedIcId(null);
                        setSelectedWireId(null);
                      }
                    }}
                  >
                    <span className="ic-dot" style={{ background: def.accentColor }} />
                    <strong>{type}</strong>
                    <span className="ic-gate-tag">{def.gateType}</span>
                  </button>
                  <button
                    className="ic-pill-info"
                    onClick={() => setDatasheetIc(type)}
                    title={`Ver pinagem e tabela verdade do ${type}`}
                  >
                    ?
                  </button>
                </div>
              );
            })}
          </div>

          <label className="ttl-toggle" title="Em CIs TTL 74xx reais, pinos de entrada sem fio flutuam em nível ALTO (1)">
            <input
              type="checkbox"
              checked={controls.ttlFloatingHigh}
              onChange={(e) => setControls((prev) => ({ ...prev, ttlFloatingHigh: e.target.checked }))}
            />
            <span>TTL Real (pino aberto = 1)</span>
          </label>

          <label
            className="ttl-toggle"
            title="No 7474 real o estado ao ligar é imprevisível — por isso se dá CLEAR antes de usar. Vale na próxima vez que ligar a bancada."
          >
            <input
              type="checkbox"
              checked={!!controls.ffRandomPowerUp}
              onChange={(e) => setControls((prev) => ({ ...prev, ffRandomPowerUp: e.target.checked }))}
            />
            <span>7474 liga em estado aleatório</span>
          </label>
        </div>

        {/* View & Debug Tools */}
        <div className="sb-section" data-tour="view-tools">
          <div className="sb-label">
            <Eye size={13} />
            <span>Visualização & Clock</span>
          </div>
          <div className="sb-grid-2">
            <button
              className={`tool-btn ${showPinouts ? 'active-subtle' : ''}`}
              onClick={() => setShowPinouts((v) => !v)}
              title="Exibir nomes dos pinos diretamente nos CIs"
            >
              <Cpu size={14} />
              <span>Pinagem</span>
            </button>

            <button
              className={`tool-btn ${showLiveSignals ? 'active-subtle' : ''}`}
              onClick={() => setShowLiveSignals((v) => !v)}
              title="Destacar trilhas energizadas (Vermelho = HI / Azul = LO)"
            >
              <Eye size={14} />
              <span>Sinais</span>
            </button>

            <button
              className={`tool-btn ${clocksPaused ? 'active-warn' : ''}`}
              onClick={() => setClocksPaused((v) => !v)}
              title={clocksPaused ? 'Retomar gerador de clock (1Hz / 10Hz / 100Hz)' : 'Pausar clock'}
            >
              {clocksPaused ? <Play size={14} /> : <Pause size={14} />}
              <span>{clocksPaused ? 'Retomar' : 'Pausar Clk'}</span>
            </button>

            <button
              className="tool-btn"
              onClick={handleClockStep}
              disabled={!clocksPaused || !controls.powerOn}
              title={
                clocksPaused
                  ? `Gera uma borda de ${controls.clock1Hz ? 'descida ↓' : 'subida ↑'} em todos os clocks (atalho: N)`
                  : 'Pause o clock para avançar borda por borda'
              }
            >
              <StepForward size={14} />
              <span>{clocksPaused ? (controls.clock1Hz ? 'Borda ↓' : 'Borda ↑') : 'Passo'}</span>
            </button>

            <button
              className={`tool-btn ${showAnalyzer ? 'active-subtle' : ''}`}
              onClick={() => setShowAnalyzer((v) => !v)}
              title="Diagrama de tempo dos sinais (analisador lógico)"
            >
              <Activity size={14} />
              <span>Analisador</span>
            </button>

            <button
              className="tool-btn"
              onClick={() => setSoundEnabled((v) => !v)}
              title={soundEnabled ? 'Silenciar buzzer' : 'Ativar som do buzzer'}
            >
              {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
              <span>{soundEnabled ? 'Som On' : 'Mudo'}</span>
            </button>
          </div>
        </div>

        {/* Schematic & Truth Table CTA */}
        <div className="sb-section">
          <button
            className="tool-btn schematic-cta full-width justify-center"
            data-tour="schematic-btn"
            onClick={() => setShowSchematicModal(true)}
            title="Gerar Esquemático Lógico (PNG/SVG) e Tabela Verdade do circuito montado"
          >
            <GitBranch size={15} />
            <span>Esquemático & Tabela</span>
          </button>
        </div>

        {/* Datasheets & JSON Save/Load */}
        <div className="sb-section" data-tour="files-tools">
          <div className="sb-row">
            <button
              className="tool-btn primary-outline flex-1"
              onClick={() => setDatasheetIc('7400')}
              title="Abrir Datasheet e Tabelas Verdade dos CIs do Lab"
            >
              <BookOpen size={14} />
              <span>Datasheets</span>
            </button>

            <button className="tool-btn icon-only" onClick={handleExportJson} title="Salvar circuito em arquivo JSON">
              <Download size={14} />
            </button>
            <button className="tool-btn icon-only" onClick={() => fileInputRef.current?.click()} title="Carregar circuito JSON">
              <Upload size={14} />
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json"
            style={{ display: 'none' }}
            onChange={handleImportJson}
          />
        </div>
      </aside>

      {/* ==================== RIGHT WORKSPACE COLUMN ==================== */}
      <div className="workspace-col">
        {/* ==================== CONTEXTUAL ALERTS & SELECTION BAR ==================== */}
        {burnedIcs.length > 0 && (
          <div className="alert-banner burned">
            <Flame size={17} />
            <strong>
              {burnedIcs.length === 1
                ? `CI ${burnedIcs[0].type} QUEIMADO!`
                : `${burnedIcs.length} CIs QUEIMADOS (${burnedIcs.map((i) => i.type).join(', ')})!`}
            </strong>
            <span>
              {burnedIcs[0].burnReason ?? 'O CI sofreu um curto-circuito e parou de funcionar.'}
            </span>
            <span className="alert-hint">
              Corrija o fio em curto antes de trocar o CI (senão o novo queimará também!).
            </span>
            <button
              className="mini-btn replace-btn"
              onClick={() =>
                burnedIcs.length === 1
                  ? handleReplaceIc(burnedIcs[0].id)
                  : handleReplaceAllBurned()
              }
            >
              <RefreshCw size={14} />
              {burnedIcs.length === 1 ? `Trocar CI ${burnedIcs[0].type}` : `Trocar todos (${burnedIcs.length})`}
            </button>
          </div>
        )}

        {sim.overload && (
          <div className="alert-banner overload">
            <AlertTriangle size={17} />
            <strong>DC OVER LOAD!</strong>
            <span>{sim.overloadReason ?? 'Curto-circuito detectado na bancada!'}</span>
            <span className="alert-hint">Remova o fio causador do curto (clique direito no fio ou Ctrl+Z).</span>
          </div>
        )}

        {sim.oscillating && (
          <div className="alert-banner info">
            <AlertTriangle size={15} />
            <strong>Circuito oscilando!</strong>
            <span>
              Há uma realimentação entre portas que nunca estabiliza (ex.: inversor ligado na própria entrada). No CI real
              isso oscila muito rápido (MHz) e o LED parece aceso pela metade; aqui o nível mostrado é só um instante.
            </span>
          </div>
        )}

        {raceNotice && !sim.oscillating && (
          <div className="alert-banner race">
            <AlertTriangle size={15} />
            <strong>Condição de corrida!</strong>
            <span>
              O resultado depende de qual porta reage primeiro (ao ligar, ou quando S̅ e R̅ voltam juntos para 1). No CI
              real é imprevisível; aqui foi escolhido um dos estados.
            </span>
            <button className="mini-btn" onClick={() => setRaceNotice(false)} title="Fechar aviso">
              <X size={13} />
            </button>
          </div>
        )}

        {mode === 'place-ic' && placingIcType && (
          <div className="alert-banner info">
            <Cpu size={15} />
            <span>
              Posicione o mouse sobre o vão central de uma das 3 protoboards e clique para encaixar o CI{' '}
              <strong>{placingIcType} ({IC_CATALOG[placingIcType].gateType})</strong>. (Esc para cancelar)
            </span>
          </div>
        )}

        {selectedIc && (
          <div className={`selection-bar ${selectedIc.burned ? 'burned-selection' : ''}`}>
            <div className="sel-info">
              <span
                className="ic-dot"
                style={{ background: selectedIc.burned ? '#ef4444' : IC_CATALOG[selectedIc.type].accentColor }}
              />
              <strong>{IC_CATALOG[selectedIc.type].fullName}</strong>
              {selectedIc.burned ? (
                <span className="badge burned-badge">
                  🔥 QUEIMADO — {selectedIc.burnReason ?? 'Precisa ser trocado'}
                </span>
              ) : (
                (() => {
                  const pwr = sim.icPowered.get(selectedIc.id);
                  if (!controls.powerOn) return <span className="badge muted">Fonte desligada</span>;
                  if (pwr?.powered) return <span className="badge ok">Alimentado (+5V & GND OK)</span>;
                  return (
                    <span className="badge warn">
                      {!pwr?.vccOk && `Falta +5V (Pino ${getPowerPins(selectedIc.type).vcc}) `}
                      {!pwr?.gndOk && `Falta GND (Pino ${getPowerPins(selectedIc.type).gnd})`}
                    </span>
                  );
                })()
              )}
            </div>
            <div className="sel-actions">
              {selectedIc.burned ? (
                <button className="mini-btn replace-btn" onClick={() => handleReplaceIc(selectedIc.id)}>
                  <RefreshCw size={14} /> Trocar CI (Substituir por novo)
                </button>
              ) : (
                !sim.icPowered.get(selectedIc.id)?.powered && (
                  <button className="mini-btn accent" onClick={() => handleAutoPowerIc(selectedIc)}>
                    <Zap size={14} /> Auto-alimentar (+5V / GND)
                  </button>
                )
              )}
              <button className="mini-btn" onClick={() => setDatasheetIc(selectedIc.type)}>
                <BookOpen size={14} /> Pinagem
              </button>
              <button className="mini-btn danger" onClick={() => handleDeleteIc(selectedIc.id)}>
                <Trash2 size={14} /> Remover CI
              </button>
            </div>
          </div>
        )}

        {selectedWireId && (
          <div className="selection-bar">
            <div className="sel-info">
              <Cable size={15} />
              <span>Fio selecionado</span>
            </div>
            <div className="sel-actions">
              <button className="mini-btn danger" onClick={() => handleDeleteWire(selectedWireId)}>
                <Trash2 size={14} /> Remover Fio (Del)
              </button>
            </div>
          </div>
        )}

        {/* ==================== MAIN ED-1000B WORKBENCH STAGE ==================== */}
        <main className="workbench-stage">
          <div className="unit-frame">
            <Ed1000bUnit
              ics={ics}
              wires={wires}
              controls={controls}
              sim={sim}
              mode={mode}
              wireStyle={wireStyle}
              placingIcType={placingIcType}
              activeWireColor={activeWireColor}
              showPinouts={showPinouts}
              showLiveSignals={showLiveSignals}
              selectedIcId={selectedIcId}
              selectedWireId={selectedWireId}
              onAddWire={handleAddWire}
              onDeleteWire={handleDeleteWire}
              onSelectWire={setSelectedWireId}
              onPlaceIc={handlePlaceIc}
              onDeleteIc={handleDeleteIc}
              onSelectIc={setSelectedIcId}
              onTogglePower={() =>
                setControls((prev) => ({
                  ...prev,
                  powerOn: !prev.powerOn,
                  powerUpSeed: prev.powerOn ? prev.powerUpSeed : newPowerUpSeed(),
                }))
              }
              onToggleSwitch={(idx) =>
                setControls((prev) => {
                  const next = [...prev.switches] as [boolean, boolean, boolean, boolean, boolean];
                  next[idx] = !next[idx];
                  return { ...prev, switches: next };
                })
              }
              onSetPulser={(pressed) =>
                setControls((prev) => ({ ...prev, pulserPressed: pressed }))
              }
              onSetMomentary={(pressed) =>
                setControls((prev) => ({ ...prev, momentaryPressed: pressed }))
              }
              onToggleCommonMode={(side) =>
                setControls((prev) =>
                  side === 'left'
                    ? { ...prev, leftCommonMode: prev.leftCommonMode === 'CATHODE' ? 'ANODE' : 'CATHODE' }
                    : { ...prev, rightCommonMode: prev.rightCommonMode === 'CATHODE' ? 'ANODE' : 'CATHODE' }
                )
              }
              onChangePot={(which, val) =>
                setControls((prev) =>
                  which === '10k' ? { ...prev, pot10k: val } : { ...prev, pot500k: val }
                )
              }
              onHoverNode={(nodeId, icPin) => setHoverInfo({ nodeId, icPin: icPin ?? null })}
            />
          </div>
        </main>

        {/* ==================== LOGIC ANALYZER (TIMING DIAGRAM) ==================== */}
        <LogicAnalyzer
          open={showAnalyzer}
          onClose={() => setShowAnalyzer(false)}
          sim={sim}
          ics={ics}
          wires={wires}
        />

        {/* ==================== BOTTOM LOGIC PROBE & STATUS BAR ==================== */}
        <footer className="statusbar" data-tour="statusbar">
          <div className="probe-readout">
            <Activity size={14} className="probe-icon" />
            <span className="probe-title">Ponta de Prova:</span>
            {hoverInfo.nodeId ? (
              <>
                <span className="probe-loc">{getNodeFriendlyName(hoverInfo.nodeId)}</span>
                {hoverInfo.icPin && <span className="probe-pin">{hoverInfo.icPin}</span>}
                <span className={`probe-badge level-${hoveredLogicLevel ?? 'Z'}`}>
                  {!controls.powerOn
                    ? 'DESLIGADO'
                    : hoveredLogicLevel === 'H'
                      ? 'HI (+5V / 1)'
                      : hoveredLogicLevel === 'L'
                        ? 'LO (0V / 0)'
                        : hoveredLogicLevel === 'X'
                          ? 'CURTO / CONFLITO!'
                          : 'FLUTUANTE (Z)'}
                </span>
              </>
            ) : (
              <span className="probe-hint">
                {currentPresetObj ? currentPresetObj.description : 'Passe o mouse sobre qualquer furo ou borne para medir o sinal lógico.'}
              </span>
            )}
          </div>

          <div className="shortcuts-hint">
            <span><kbd>1</kbd>–<kbd>5</kbd> Chaves</span>
            <span><kbd>Espaço</kbd> Pulser</span>
            {clocksPaused && <span><kbd>N</kbd> Borda do clock</span>}
            <span><kbd>Click Dir.</kbd> Apagar fio</span>
            <span><kbd>Ctrl+Z</kbd> Desfazer</span>
          </div>
        </footer>
      </div>

      {/* ==================== DATASHEET MODAL ==================== */}
      {datasheetIc && (
        <DatasheetModal
          initialIc={datasheetIc}
          onClose={() => setDatasheetIc(null)}
          onSelectToPlace={(type) => {
            setMode('place-ic');
            setPlacingIcType(type);
          }}
        />
      )}

      {/* ==================== SCHEMATIC & TRUTH TABLE MODAL ==================== */}
      {showSchematicModal && (
        <SchematicModal
          ics={ics}
          wires={wires}
          controls={controls}
          onClose={() => setShowSchematicModal(false)}
        />
      )}

      {/* ==================== INTERACTIVE GUIDED TOUR ==================== */}
      {showTour && <GuidedTour onClose={handleCloseTour} />}
    </div>
  );
}
