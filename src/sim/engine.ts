import { getElectricalGroup, getIcPinHoleId, PANEL_JACKS } from './boardLayout';
import { IC_CATALOG, getPowerPins } from './icCatalog';
import {
  CommonMode,
  Counter7490State,
  FlipFlopInternalState,
  SequentialState,
  LabControlsState,
  LogicLevel,
  PlacedIc,
  SimulationResult,
  Wire,
} from './types';

class UnionFind {
  private parent = new Map<string, string>();

  find(x: string): string {
    let root = x;
    while (this.parent.has(root) && this.parent.get(root) !== root) {
      root = this.parent.get(root)!;
    }
    let curr = x;
    while (this.parent.has(curr) && this.parent.get(curr) !== root) {
      const next = this.parent.get(curr)!;
      this.parent.set(curr, root);
      curr = next;
    }
    if (!this.parent.has(x)) {
      this.parent.set(x, root);
    }
    return root;
  }

  union(a: string, b: string) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) {
      this.parent.set(rb, ra);
    }
  }
}

function defaultFfState(): FlipFlopInternalState {
  return { q1: 0, q1Bar: 1, prevClk1: 0, q2: 0, q2Bar: 1, prevClk2: 0 };
}

/** Typical 74LS voltages, used only by the voltmeter (logic uses H/L). */
export const TTL_VOLTS = {
  outHigh: 3.4, // VOH typical (min. guaranteed 2.7 V)
  outLow: 0.2, // VOL typical with light load
  floatingInput: 1.5, // a disconnected 74LS input measures ~1.5 V
  inputThreshold: 1.3, // real switching point of a 74LS input (VIL max 0.8 V, VIH min 2.0 V)
};

/** Small deterministic hash so the "random" power-up state is a pure function of (id, seed). */
function hash32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Power-up state of a 7490: 0000 by default, or pseudo-random per chip when enabled. */
function powerUp7490State(icId: string, controls: LabControlsState): Counter7490State {
  if (!controls.ffRandomPowerUp) return { kind: '7490', qa: 0, m5: 0, prevCkA: 0, prevCkB: 0 };
  const h = hash32(`${icId}:${controls.powerUpSeed ?? 0}:7490`);
  return { kind: '7490', qa: (h & 1) as 0 | 1, m5: ((h >>> 1) % 5) as Counter7490State['m5'], prevCkA: 0, prevCkB: 0 };
}

const is7490 = (st: SequentialState): st is Counter7490State => 'kind' in st && st.kind === '7490';

/** Power-up state of a 7474: Q=0 by default, or pseudo-random per chip when enabled. */
function powerUpFfState(icId: string, controls: LabControlsState): FlipFlopInternalState {
  if (!controls.ffRandomPowerUp) return defaultFfState();
  const h = hash32(`${icId}:${controls.powerUpSeed ?? 0}`);
  const q1 = (h & 1) as 0 | 1;
  const q2 = ((h >>> 1) & 1) as 0 | 1;
  return { q1, q1Bar: (1 - q1) as 0 | 1, prevClk1: 0, q2, q2Bar: (1 - q2) as 0 | 1, prevClk2: 0 };
}

function evalLedGroup(
  levels: [LogicLevel, LogicLevel, LogicLevel, LogicLevel], // [D, C, B, A]
  mode: CommonMode,
  powerOn: boolean
): { leds: [boolean, boolean, boolean, boolean]; hex: string } {
  if (!powerOn) {
    return { leds: [false, false, false, false], hex: '' };
  }
  const leds: [boolean, boolean, boolean, boolean] = [false, false, false, false];
  let value = 0;
  let anyConnected = false;

  for (let i = 0; i < 4; i++) {
    const lv = levels[i];
    if (lv !== 'Z') anyConnected = true;
    // In CATHODE mode: HIGH (1) turns LED ON. In ANODE mode: LOW (0) turns LED ON.
    const isLit = mode === 'CATHODE' ? lv === 'H' : lv === 'L';
    leds[i] = isLit;
    // The 7-segment value follows the logic level (HIGH = 1), independent of the
    // LED common mode, so ANODE mode does not invert the number shown.
    if (lv === 'H') {
      value |= 1 << (3 - i); // i=0 -> D (8), i=1 -> C (4), i=2 -> B (2), i=3 -> A (1)
    }
  }

  const hexChars = '0123456789ABCDEF';
  return {
    leds,
    hex: anyConnected ? hexChars[value] : '0',
  };
}

export function simulateCircuit(
  ics: PlacedIc[],
  wires: Wire[],
  controls: LabControlsState,
  prevFfStates: Map<string, SequentialState>,
  prevGateOutputs: Map<string, 0 | 1> = new Map()
): SimulationResult {
  const uf = new UnionFind();

  // Register all panel jacks
  for (const jack of PANEL_JACKS) {
    uf.find(jack.id);
  }

  // Register all wires
  for (const w of wires) {
    const gFrom = getElectricalGroup(w.from);
    const gTo = getElectricalGroup(w.to);
    uf.union(gFrom, gTo);
  }

  // Momentary SPST button bridges pb1_a and pb1_b when pressed
  if (controls.momentaryPressed) {
    uf.union('panel:pb1_a', 'panel:pb1_b');
  }

  // Collect all strips referenced by ICs so we know their root nets
  const icPinRoots = new Map<string, string[]>(); // ic.id -> array of 15 entries (index 1..14)
  for (const ic of ics) {
    const roots: string[] = [''];
    for (let pin = 1; pin <= 14; pin++) {
      const holeId = getIcPinHoleId(ic.board, ic.startCol, pin);
      const grp = getElectricalGroup(holeId);
      roots.push(uf.find(grp));
    }
    icPinRoots.set(ic.id, roots);
  }

  // Build holeGroupMap for all known strips & jacks
  const holeGroupMap = new Map<string, string>();
  const allKnownGroups = new Set<string>();
  for (const jack of PANEL_JACKS) {
    const r = uf.find(jack.id);
    holeGroupMap.set(jack.id, r);
    allKnownGroups.add(r);
  }
  for (const w of wires) {
    const gFrom = getElectricalGroup(w.from);
    const gTo = getElectricalGroup(w.to);
    const r = uf.find(gFrom);
    holeGroupMap.set(gFrom, r);
    holeGroupMap.set(gTo, r);
    allKnownGroups.add(r);
  }
  for (const ic of ics) {
    for (let pin = 1; pin <= 14; pin++) {
      const holeId = getIcPinHoleId(ic.board, ic.startCol, pin);
      const grp = getElectricalGroup(holeId);
      const r = uf.find(grp);
      holeGroupMap.set(grp, r);
      allKnownGroups.add(r);
    }
  }

  // If power is OFF, everything is inactive
  if (!controls.powerOn) {
    const emptyStates = new Map<string, LogicLevel>();
    for (const r of allKnownGroups) emptyStates.set(r, 'Z');
    const icPowered = new Map<string, { powered: boolean; vccOk: boolean; gndOk: boolean }>();
    for (const ic of ics) icPowered.set(ic.id, { powered: false, vccOk: false, gndOk: false });
    return {
      nodeStates: emptyStates,
      holeGroupMap,
      icPowered,
      newlyBurnedIcs: new Map(),
      overload: false,
      overloadReason: null,
      leftLeds: [false, false, false, false],
      rightLeds: [false, false, false, false],
      leftHex: '',
      rightHex: '',
      buzzerActive: false,
      voltmeterV: 0,
      ammeterA: 0,
      nextFlipFlopStates: new Map(),
      nextGateOutputs: new Map(),
      oscillating: false,
      hasFeedbackLoop: false,
      raceCondition: false,
    };
  }

  // Fixed panel drivers
  const fixedDrivers: Array<{ root: string; level: 'H' | 'L'; label: string }> = [
    { root: uf.find('panel:vcc'), level: 'H', label: '+5V' },
    { root: uf.find('panel:gnd'), level: 'L', label: 'GND' },
    { root: uf.find('panel:gnd2'), level: 'L', label: 'COM' },
    { root: uf.find('panel:sw1'), level: controls.switches[0] ? 'H' : 'L', label: 'SW1' },
    { root: uf.find('panel:sw2'), level: controls.switches[1] ? 'H' : 'L', label: 'SW2' },
    { root: uf.find('panel:sw3'), level: controls.switches[2] ? 'H' : 'L', label: 'SW3' },
    { root: uf.find('panel:sw4'), level: controls.switches[3] ? 'H' : 'L', label: 'SW4' },
    { root: uf.find('panel:sw5'), level: controls.switches[4] ? 'H' : 'L', label: 'SW5' },
    { root: uf.find('panel:pulser_pos'), level: controls.pulserPressed ? 'H' : 'L', label: 'PUL+' },
    { root: uf.find('panel:pulser_neg'), level: controls.pulserPressed ? 'L' : 'H', label: 'PUL-' },
    { root: uf.find('panel:clk1'), level: controls.clock1Hz ? 'H' : 'L', label: '1Hz' },
    { root: uf.find('panel:clk10'), level: controls.clock10Hz ? 'H' : 'L', label: '10Hz' },
    { root: uf.find('panel:clk100'), level: controls.clock100Hz ? 'H' : 'L', label: '100Hz' },
    { root: uf.find('panel:ac5v'), level: controls.ac5v ? 'H' : 'L', label: 'AC5V' },
  ];

  // Check for direct shorts among fixed drivers
  const baseStates = new Map<string, LogicLevel>();
  const baseDriverLabels = new Map<string, { level: 'H' | 'L'; label: string }>();
  let overload = false;
  let overloadReason: string | null = null;

  for (const drv of fixedDrivers) {
    const existing = baseDriverLabels.get(drv.root);
    if (existing && existing.level !== drv.level) {
      overload = true;
      overloadReason = `Curto-circuito entre ${existing.label} (${existing.level === 'H' ? '+5V' : '0V'}) e ${drv.label} (${drv.level === 'H' ? '+5V' : '0V'})!`;
      baseStates.set(drv.root, 'X');
    } else if (!existing) {
      baseDriverLabels.set(drv.root, { level: drv.level, label: drv.label });
      baseStates.set(drv.root, drv.level);
    }
  }

  // Potentiometer wiper: real voltage for the voltmeter, and the logic level a 74LS
  // input would read (switching point ~1.3 V, not half of 5 V)
  const analogVoltage = new Map<string, number>(); // root -> volts (pot wipers)
  const evalPot = (aId: string, wId: string, bId: string, pos: number) => {
    const aLv = baseStates.get(uf.find(aId)) ?? 'Z';
    const bLv = baseStates.get(uf.find(bId)) ?? 'Z';
    const wRoot = uf.find(wId);
    if (baseStates.has(wRoot)) return;
    if ((aLv === 'H' && bLv === 'L') || (aLv === 'L' && bLv === 'H')) {
      const highAtA = aLv === 'H';
      const v = highAtA ? (1 - pos) * 5 : pos * 5;
      analogVoltage.set(wRoot, v);
      baseStates.set(wRoot, v >= TTL_VOLTS.inputThreshold ? 'H' : 'L');
    }
  };
  evalPot('panel:pot10k_1', 'panel:pot10k_w', 'panel:pot10k_2', controls.pot10k);
  evalPot('panel:pot500k_1', 'panel:pot500k_w', 'panel:pot500k_2', controls.pot500k);

  // Determine which ICs are properly powered (VCC pin = H, GND pin = L; 14/7 for most chips,
  // 5/10 for the 7490) and detect reversed polarity burn
  const icPowered = new Map<string, { powered: boolean; vccOk: boolean; gndOk: boolean }>();
  const newlyBurnedIcs = new Map<string, string>();

  for (const ic of ics) {
    if (ic.burned) {
      icPowered.set(ic.id, { powered: false, vccOk: false, gndOk: false });
      continue;
    }
    const roots = icPinRoots.get(ic.id)!;
    const power = getPowerPins(ic.type);
    const vccLv = baseStates.get(roots[power.vcc]) ?? 'Z';
    const gndLv = baseStates.get(roots[power.gnd]) ?? 'Z';

    // Reversed polarity: GND (0V) on the VCC pin AND +5V on the GND pin -> instant burn!
    if (vccLv === 'L' && gndLv === 'H') {
      newlyBurnedIcs.set(
        ic.id,
        `Alimentação invertida (+5V no Pino ${power.gnd} GND e 0V no Pino ${power.vcc} VCC)!`
      );
      icPowered.set(ic.id, { powered: false, vccOk: false, gndOk: false });
      if (!overload) {
        overload = true;
        overloadReason = `CI ${ic.type} queimado por alimentação invertida!`;
      }
      continue;
    }

    const vccOk = vccLv === 'H';
    const gndOk = gndLv === 'L';
    icPowered.set(ic.id, { powered: !overload && vccOk && gndOk, vccOk, gndOk });
  }

  // Prepare flip-flop states (track which ICs are newly initialized so power-on never causes a phantom clock edge)
  const workingFf = new Map<string, SequentialState>();
  const newlyInitializedFf = new Set<string>();
  for (const ic of ics) {
    if (ic.type === '7474' || ic.type === '7490') {
      const prev = prevFfStates.get(ic.id);
      const prevMatches = prev && (ic.type === '7490') === is7490(prev);
      if (prev && prevMatches) {
        workingFf.set(ic.id, { ...prev });
      } else {
        workingFf.set(ic.id, ic.type === '7490' ? powerUp7490State(ic.id, controls) : powerUpFfState(ic.id, controls));
        newlyInitializedFf.add(ic.id);
      }
    }
  }

  // Helper to read a logic level as the bit a TTL input sees
  const levelToBit = (lv: LogicLevel): 0 | 1 => {
    if (lv === 'H') return 1;
    if (lv === 'L') return 0;
    if (lv === 'Z') return controls.ttlFloatingHigh ? 1 : 0;
    return 0;
  };
  const readBit = (states: Map<string, LogicLevel>, root: string): 0 | 1 =>
    levelToBit(states.get(root) ?? 'Z');

  // ---------------------------------------------------------------------------
  // Static list of every combinational gate and flip-flop output of powered ICs.
  // Each output is identified by a stable key `${ic.id}:${pin}` so that its last
  // value can be remembered between simulations (needed for latches built with
  // gates, e.g. an S̅R̅ latch with two NANDs).
  // ---------------------------------------------------------------------------
  type GateUnit = { key: string; inputs: string[]; out: string; fn: (bits: Array<0 | 1>) => 0 | 1 };
  type FfPin = { key: string; icId: string; out: string; read: (st: SequentialState) => 0 | 1 };
  const gateUnits: GateUnit[] = [];
  const ffPins: FfPin[] = [];
  const twoInputFn: Record<string, (b: Array<0 | 1>) => 0 | 1> = {
    '7400': (b) => (b[0] & b[1] ? 0 : 1),
    '7408': (b) => (b[0] & b[1]) as 0 | 1,
    '7432': (b) => (b[0] | b[1]) as 0 | 1,
    '7486': (b) => (b[0] ^ b[1]) as 0 | 1,
  };
  for (const ic of ics) {
    if (!icPowered.get(ic.id)?.powered) continue;
    const r = icPinRoots.get(ic.id)!;
    const fn2 = twoInputFn[ic.type];
    if (fn2) {
      const gates: Array<[number, number, number]> = [
        [1, 2, 3],
        [4, 5, 6],
        [9, 10, 8],
        [12, 13, 11],
      ];
      for (const [pA, pB, pY] of gates) {
        gateUnits.push({ key: `${ic.id}:${pY}`, inputs: [r[pA], r[pB]], out: r[pY], fn: fn2 });
      }
    } else if (ic.type === '7404') {
      const invs: Array<[number, number]> = [
        [1, 2],
        [3, 4],
        [5, 6],
        [9, 8],
        [11, 10],
        [13, 12],
      ];
      for (const [pA, pY] of invs) {
        gateUnits.push({ key: `${ic.id}:${pY}`, inputs: [r[pA]], out: r[pY], fn: (b) => (b[0] ? 0 : 1) });
      }
    } else if (ic.type === '7474') {
      const ff = (st: SequentialState) => st as FlipFlopInternalState;
      ffPins.push({ key: `${ic.id}:5`, icId: ic.id, out: r[5], read: (st) => ff(st).q1 });
      ffPins.push({ key: `${ic.id}:6`, icId: ic.id, out: r[6], read: (st) => ff(st).q1Bar });
      ffPins.push({ key: `${ic.id}:9`, icId: ic.id, out: r[9], read: (st) => ff(st).q2 });
      ffPins.push({ key: `${ic.id}:8`, icId: ic.id, out: r[8], read: (st) => ff(st).q2Bar });
    } else if (ic.type === '7490') {
      const cnt = (st: SequentialState) => st as Counter7490State;
      ffPins.push({ key: `${ic.id}:12`, icId: ic.id, out: r[12], read: (st) => cnt(st).qa });
      ffPins.push({ key: `${ic.id}:9`, icId: ic.id, out: r[9], read: (st) => (cnt(st).m5 & 1) as 0 | 1 });
      ffPins.push({ key: `${ic.id}:8`, icId: ic.id, out: r[8], read: (st) => ((cnt(st).m5 >> 1) & 1) as 0 | 1 });
      ffPins.push({ key: `${ic.id}:11`, icId: ic.id, out: r[11], read: (st) => ((cnt(st).m5 >> 2) & 1) as 0 | 1 });
    }
  }

  // Which output keys drive each net
  const rootDrivers = new Map<string, string[]>();
  const addDriver = (root: string, key: string) => {
    const list = rootDrivers.get(root);
    if (list) list.push(key);
    else rootDrivers.set(root, [key]);
  };
  for (const g of gateUnits) addDriver(g.out, g.key);
  for (const f of ffPins) addDriver(f.out, f.key);

  // Resolve the level of a net from the fixed panel drivers + IC outputs on it
  const netLevel = (root: string, outVals: Map<string, 0 | 1>): LogicLevel => {
    const fixed = baseStates.get(root);
    if (fixed === 'X') return 'X';
    const keys = rootDrivers.get(root);
    if (!keys) return fixed ?? 'Z';
    let lv: LogicLevel | undefined = fixed;
    for (const k of keys) {
      const v = outVals.get(k);
      if (v === undefined) continue;
      const l: LogicLevel = v ? 'H' : 'L';
      if (lv === undefined) lv = l;
      else if (lv !== l) return 'X'; // output fighting a rail/switch or another output
    }
    return lv ?? 'Z';
  };

  // Combinational feedback loop detection (gate output reaching its own input
  // through other gates only). Nets driven by the panel are not part of a loop.
  const hasFeedbackLoop = (() => {
    const edges = new Map<string, Set<string>>();
    for (const g of gateUnits) {
      if (baseStates.has(g.out)) continue;
      for (const inp of g.inputs) {
        if (baseStates.has(inp)) continue;
        if (!edges.has(inp)) edges.set(inp, new Set());
        edges.get(inp)!.add(g.out);
      }
    }
    const color = new Map<string, 1 | 2>(); // 1 = visiting, 2 = done
    const dfs = (n: string): boolean => {
      color.set(n, 1);
      for (const m of edges.get(n) ?? []) {
        const c = color.get(m);
        if (c === 1) return true;
        if (c === undefined && dfs(m)) return true;
      }
      color.set(n, 2);
      return false;
    };
    for (const n of edges.keys()) {
      if (!color.has(n) && dfs(n)) return true;
    }
    return false;
  })();

  // Gate memory carried between simulations and between flip-flop passes
  let gateMem = new Map<string, 0 | 1>(prevGateOutputs);
  let oscillating = false;
  let raceCondition = false;

  /**
   * Settles the combinational logic given the current flip-flop outputs.
   * Gauss-Seidel style: each gate is evaluated one at a time and its new value is
   * immediately visible to the next gates. Starting from the previous gate values
   * keeps latches made of gates in their stored state. If the values never settle
   * (e.g. an inverter wired to its own input) the circuit is flagged as oscillating.
   */
  const runCombinationalPass = (ffStates: Map<string, SequentialState>): Map<string, LogicLevel> => {
    const seedVals = new Map<string, 0 | 1>();
    for (const g of gateUnits) {
      const seeded = gateMem.get(g.key);
      if (seeded !== undefined) seedVals.set(g.key, seeded);
    }
    for (const f of ffPins) {
      const st = ffStates.get(f.icId);
      if (st) seedVals.set(f.key, f.read(st));
    }

    const settle = (order: GateUnit[]) => {
      const vals = new Map(seedVals);
      const maxSweeps = 50 + order.length * 2;
      let done = order.length === 0;
      for (let sweep = 0; sweep < maxSweeps && !done; sweep++) {
        let changed = false;
        for (const g of order) {
          const bits = g.inputs.map((root) => levelToBit(netLevel(root, vals)));
          const y = g.fn(bits);
          if (vals.get(g.key) !== y) {
            vals.set(g.key, y);
            changed = true;
          }
        }
        if (!changed) done = true;
      }
      return { vals, done };
    };

    const { vals: outVals, done: converged } = settle(gateUnits);
    oscillating = !converged;

    // Race condition: in a loop of gates, settling the gates in the opposite order
    // reaches a different stable state -> the real result depends on which gate is
    // faster (e.g. S̅ and R̅ of a NAND latch returning to 1 together, or power-up).
    if (converged && hasFeedbackLoop) {
      const reversed = settle([...gateUnits].reverse());
      if (reversed.done && gateUnits.some((g) => reversed.vals.get(g.key) !== outVals.get(g.key))) {
        raceCondition = true;
      }
    }

    // Remember the settled gate outputs. If the logic oscillates there is no stable state
    // to remember, so the previous memory is kept: running again with the same inputs then
    // gives exactly the same result (needed by the app, which re-runs with the committed memory).
    if (converged) {
      const nextMem = new Map<string, 0 | 1>();
      for (const g of gateUnits) {
        const v = outVals.get(g.key);
        if (v !== undefined) nextMem.set(g.key, v);
      }
      gateMem = nextMem;
    }

    const states = new Map<string, LogicLevel>(baseStates);
    for (const root of rootDrivers.keys()) {
      states.set(root, netLevel(root, outVals));
    }
    return states;
  };

  // Phase 1: Settle combinational logic with previous FF outputs
  let nodeStates = overload ? new Map(baseStates) : runCombinationalPass(workingFf);

  // Sync initial clock levels on newly powered 7474/7490 chips to avoid a phantom clock edge on boot
  if (!overload && newlyInitializedFf.size > 0) {
    for (const ic of ics) {
      if (!newlyInitializedFf.has(ic.id)) continue;
      const r = icPinRoots.get(ic.id)!;
      const st = workingFf.get(ic.id)!;
      if (is7490(st)) {
        st.prevCkA = readBit(nodeStates, r[14]);
        st.prevCkB = readBit(nodeStates, r[1]);
      } else {
        st.prevClk1 = readBit(nodeStates, r[3]);
        st.prevClk2 = readBit(nodeStates, r[11]);
      }
    }
  }

  // Phase 2: Evaluate 7474 flip-flops and 7490 counters (supports ripple chains of any length)
  if (!overload) {
    const ff1Latched = new Set<string>();
    const ff2Latched = new Set<string>();
    const ckaLatched = new Set<string>();
    const ckbLatched = new Set<string>();
    // Units whose asynchronous reset/preset was active in the previous pass. A clock edge
    // that appears right after the reset was CAUSED by the reset (e.g. QA cleared by R0 falls
    // into CKB, or Q̅ of a cleared 7474 rises into the next stage): in the real chip it
    // arrives while the reset is still active, so it is ignored.
    let heldLastPass = new Set<string>();

    // Each ripple stage needs one pass: 2 flip-flops per 7474; a 7490 may need one pass for
    // CKA, one for CKB (QA -> CKB) and one for an asynchronous reset fed back from its outputs
    const ffCount =
      ics.filter((ic) => ic.type === '7474').length * 2 + ics.filter((ic) => ic.type === '7490').length * 4;
    const maxFfPasses = ffCount + 2;
    for (let pass = 0; pass < maxFfPasses; pass++) {
      let anyFfChanged = false;
      const heldThisPass = new Set<string>();

      for (const ic of ics) {
        if (ic.type !== '7474' && ic.type !== '7490') continue;
        const pwr = icPowered.get(ic.id);
        if (!pwr?.powered) continue;

        const r = icPinRoots.get(ic.id)!;
        const seq = workingFf.get(ic.id)!;

        if (is7490(seq)) {
          // 7490: R9(1)·R9(2) forces 1001 (priority), R0(1)·R0(2) forces 0000, otherwise
          // CKA↓ toggles QA and CKB↓ advances QB QC QD through 0..4
          const r0 = readBit(nodeStates, r[2]) & readBit(nodeStates, r[3]);
          const r9 = readBit(nodeStates, r[6]) & readBit(nodeStates, r[7]);
          const cka = readBit(nodeStates, r[14]);
          const ckb = readBit(nodeStates, r[1]);
          let qa = seq.qa;
          let m5 = seq.m5;
          const justReleased = heldLastPass.has(`${ic.id}:R`);
          if (r9) {
            qa = 1;
            m5 = 4;
            heldThisPass.add(`${ic.id}:R`);
          } else if (r0) {
            qa = 0;
            m5 = 0;
            heldThisPass.add(`${ic.id}:R`);
          } else if (!justReleased) {
            if (!ckaLatched.has(ic.id) && seq.prevCkA === 1 && cka === 0) {
              qa = (1 - qa) as 0 | 1;
              ckaLatched.add(ic.id);
            }
            if (!ckbLatched.has(ic.id) && seq.prevCkB === 1 && ckb === 0) {
              m5 = ((m5 + 1) % 5) as Counter7490State['m5'];
              ckbLatched.add(ic.id);
            }
          }
          if (qa !== seq.qa || m5 !== seq.m5 || cka !== seq.prevCkA || ckb !== seq.prevCkB) {
            seq.qa = qa;
            seq.m5 = m5;
            seq.prevCkA = cka;
            seq.prevCkB = ckb;
            anyFfChanged = true;
          }
          continue;
        }

        const st = seq;

        // Flip-Flop 1: 1=CLR̅, 2=D, 3=CLK, 4=PRE̅, 5=Q, 6=Q̅
        const clr1 = readBit(nodeStates, r[1]);
        const d1 = readBit(nodeStates, r[2]);
        const clk1 = readBit(nodeStates, r[3]);
        const pre1 = readBit(nodeStates, r[4]);

        let nq1 = st.q1;
        let nq1Bar = st.q1Bar;
        if (pre1 === 0 || clr1 === 0) heldThisPass.add(`${ic.id}:1`);
        if (pre1 === 0 && clr1 === 0) {
          nq1 = 1;
          nq1Bar = 1;
        } else if (pre1 === 0) {
          nq1 = 1;
          nq1Bar = 0;
        } else if (clr1 === 0) {
          nq1 = 0;
          nq1Bar = 1;
        } else if (!heldLastPass.has(`${ic.id}:1`) && !ff1Latched.has(ic.id) && st.prevClk1 === 0 && clk1 === 1) {
          nq1 = d1;
          nq1Bar = d1 ? 0 : 1;
          ff1Latched.add(ic.id);
        }

        // Flip-Flop 2: 13=CLR̅, 12=D, 11=CLK, 10=PRE̅, 9=Q, 8=Q̅
        const clr2 = readBit(nodeStates, r[13]);
        const d2 = readBit(nodeStates, r[12]);
        const clk2 = readBit(nodeStates, r[11]);
        const pre2 = readBit(nodeStates, r[10]);

        let nq2 = st.q2;
        let nq2Bar = st.q2Bar;
        if (pre2 === 0 || clr2 === 0) heldThisPass.add(`${ic.id}:2`);
        if (pre2 === 0 && clr2 === 0) {
          nq2 = 1;
          nq2Bar = 1;
        } else if (pre2 === 0) {
          nq2 = 1;
          nq2Bar = 0;
        } else if (clr2 === 0) {
          nq2 = 0;
          nq2Bar = 1;
        } else if (!heldLastPass.has(`${ic.id}:2`) && !ff2Latched.has(ic.id) && st.prevClk2 === 0 && clk2 === 1) {
          nq2 = d2;
          nq2Bar = d2 ? 0 : 1;
          ff2Latched.add(ic.id);
        }

        if (
          nq1 !== st.q1 ||
          nq1Bar !== st.q1Bar ||
          nq2 !== st.q2 ||
          nq2Bar !== st.q2Bar ||
          clk1 !== st.prevClk1 ||
          clk2 !== st.prevClk2
        ) {
          st.q1 = nq1;
          st.q1Bar = nq1Bar;
          st.prevClk1 = clk1;
          st.q2 = nq2;
          st.q2Bar = nq2Bar;
          st.prevClk2 = clk2;
          anyFfChanged = true;
        }
      }

      heldLastPass = heldThisPass;
      if (!anyFfChanged) break;
      // Phase 3: Re-settle combinational logic with updated FF outputs
      nodeStates = runCombinationalPass(workingFf);
    }
  }

  // Ensure all known groups have an explicit state
  for (const r of allKnownGroups) {
    if (!nodeStates.has(r)) {
      nodeStates.set(r, 'Z');
    }
  }

  // Check if any powered IC output pin ended in contention ('X') -> short circuit burns that IC!
  for (const ic of ics) {
    if (ic.burned || newlyBurnedIcs.has(ic.id)) continue;
    const pwr = icPowered.get(ic.id);
    if (!pwr?.powered) continue;
    const roots = icPinRoots.get(ic.id)!;
    const def = IC_CATALOG[ic.type];

    for (const pinDef of def.pins) {
      if (pinDef.role !== 'output') continue;
      const root = roots[pinDef.pin];
      if (nodeStates.get(root) === 'X') {
        const fixedDrv = baseDriverLabels.get(root);
        const targetText = fixedDrv
          ? `${fixedDrv.label} (${fixedDrv.level === 'H' ? '+5V' : '0V'})`
          : 'outra saída com nível oposto';
        newlyBurnedIcs.set(
          ic.id,
          `Curto na saída Pino ${pinDef.pin} (${pinDef.name}) ligado diretamente em ${targetText}!`
        );
        break;
      }
    }
  }

  // Check if any net ended in contention ('X')
  for (const [, lv] of nodeStates) {
    if (lv === 'X' && !overload) {
      overload = true;
      overloadReason = 'Conflito lógico: saída em curto com sinal de nível oposto!';
    }
  }

  const getJackState = (id: string): LogicLevel => nodeStates.get(uf.find(id)) ?? 'Z';

  // Top LEDs & 7-Segment Displays
  const leftRes = evalLedGroup(
    [
      getJackState('panel:led_L_D'),
      getJackState('panel:led_L_C'),
      getJackState('panel:led_L_B'),
      getJackState('panel:led_L_A'),
    ],
    controls.leftCommonMode,
    controls.powerOn && !overload
  );

  const rightRes = evalLedGroup(
    [
      getJackState('panel:led_R_D'),
      getJackState('panel:led_R_C'),
      getJackState('panel:led_R_B'),
      getJackState('panel:led_R_A'),
    ],
    controls.rightCommonMode,
    controls.powerOn && !overload
  );

  // Buzzer
  const buzzerActive = !overload && getJackState('panel:buzzer') === 'H';

  // Voltmeter reading (0..15V): difference between V+ and V- probes, using typical
  // 74LS voltages (an IC output HIGH measures ~3.4 V, not 5 V)
  const icInputRoots = new Set<string>();
  for (const g of gateUnits) for (const inp of g.inputs) icInputRoots.add(inp);
  for (const ic of ics) {
    if ((ic.type !== '7474' && ic.type !== '7490') || !icPowered.get(ic.id)?.powered) continue;
    const r = icPinRoots.get(ic.id)!;
    for (const pin of IC_CATALOG[ic.type].pins) if (pin.role === 'input') icInputRoots.add(r[pin.pin]);
  }
  const netVoltage = (jackId: string): number | null => {
    const root = uf.find(jackId);
    const lv = nodeStates.get(root) ?? 'Z';
    if (lv === 'X') return null;
    const analog = analogVoltage.get(root);
    if (analog !== undefined) return analog;
    const fixed = baseDriverLabels.get(root);
    if (fixed) return fixed.level === 'H' ? 5.0 : 0.0;
    if (lv === 'H') return TTL_VOLTS.outHigh;
    if (lv === 'L') return TTL_VOLTS.outLow;
    if (icInputRoots.has(root)) return TTL_VOLTS.floatingInput;
    return null;
  };
  let voltmeterV = 0;
  if (!overload) {
    const vPos = netVoltage('panel:vm_pos');
    const vNeg = netVoltage('panel:vm_neg');
    if (vPos !== null && vNeg !== null) {
      voltmeterV = Math.max(0, vPos - vNeg);
    }
  }

  // Ammeter reading (0..1A): realistic quiescent + active current
  let poweredCount = 0;
  for (const p of icPowered.values()) {
    if (p.powered) poweredCount++;
  }
  const litLedCount =
    leftRes.leds.filter(Boolean).length + rightRes.leds.filter(Boolean).length;
  const ammeterA = overload
    ? 0.96
    : Math.min(0.95, 0.04 + poweredCount * 0.018 + litLedCount * 0.015 + (buzzerActive ? 0.035 : 0));

  return {
    nodeStates,
    holeGroupMap,
    icPowered,
    newlyBurnedIcs,
    overload,
    overloadReason,
    leftLeds: leftRes.leds,
    rightLeds: rightRes.leds,
    leftHex: leftRes.hex,
    rightHex: rightRes.hex,
    buzzerActive,
    voltmeterV,
    ammeterA,
    nextFlipFlopStates: workingFf,
    nextGateOutputs: gateMem,
    oscillating: !overload && oscillating,
    hasFeedbackLoop,
    raceCondition: !overload && !oscillating && raceCondition,
  };
}
