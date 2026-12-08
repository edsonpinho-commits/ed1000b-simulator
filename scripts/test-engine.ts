/**
 * Testes do motor de simulação (sem interface).
 * Rodar com:  npm test
 *
 * Cada teste monta um circuito na protoboard virtual, muda chaves/clock e
 * confere o resultado. Se algo quebrar depois de mexer no engine, aparece aqui.
 */
import { simulateCircuit } from '../src/sim/engine';
import { CIRCUIT_PRESETS } from '../src/sim/presets';
import { getIcPinHoleId } from '../src/sim/boardLayout';
import { extractSchematic, generateTruthTable } from '../src/sim/schematic';
import type {
  FlipFlopInternalState,
  LabControlsState,
  PlacedIc,
  SimulationResult,
  Wire,
} from '../src/sim/types';

const BASE: LabControlsState = {
  powerOn: true,
  switches: [false, false, false, false, false],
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
};

type Sw = [boolean, boolean, boolean, boolean, boolean];
const sw = (...on: number[]): Sw => [1, 2, 3, 4, 5].map((n) => on.includes(n)) as Sw;

/** Mantém a memória (flip-flops + portas) entre chamadas, como o App faz. */
class Bench {
  ff = new Map<string, FlipFlopInternalState>();
  gates = new Map<string, 0 | 1>();
  constructor(public ics: PlacedIc[], public wires: Wire[]) {}
  run(c: Partial<LabControlsState> = {}): SimulationResult {
    const r = simulateCircuit(this.ics, this.wires, { ...BASE, ...c }, this.ff, this.gates);
    this.ff = r.nextFlipFlopStates;
    this.gates = r.nextGateOutputs;
    return r;
  }
}

/** Nível lógico (0/1) de um furo da protoboard ou jack do painel. */
function levelAt(r: SimulationResult, nodeId: string): 0 | 1 | 'Z' | 'X' {
  let group = nodeId;
  if (nodeId.startsWith('bb:')) {
    const [, b, row, c] = nodeId.split(':');
    group = `strip:${b}:${'abcde'.includes(row) ? 'top' : 'bot'}:${c}`;
  }
  const lv = r.nodeStates.get(r.holeGroupMap.get(group) ?? group) ?? 'Z';
  return lv === 'H' ? 1 : lv === 'L' ? 0 : lv;
}

let failures = 0;
function check(name: string, got: unknown, expected: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? '✔' : '✘'} ${name}${ok ? '' : `\n    esperado: ${JSON.stringify(expected)}\n    obtido:   ${JSON.stringify(got)}`}`);
}

const preset = (id: string) => CIRCUIT_PRESETS.find((p) => p.id === id)!;
let wid = 0;
const W = (from: string, to: string): Wire => ({ id: `t${wid++}`, from, to, color: '#22c55e' });

/** Furo livre na mesma tira do pino (linhas g..j embaixo, a..d em cima). */
let rowTurn = 0;
function pinHole(board: 0 | 1 | 2, startCol: number, pin: number): string {
  const [, b, row, c] = getIcPinHoleId(board, startCol, pin).split(':');
  const rows = row === 'f' ? ['g', 'h', 'i', 'j'] : ['a', 'b', 'c', 'd'];
  return `bb:${b}:${rows[rowTurn++ % 4]}:${c}`;
}

// ---------------------------------------------------------------------------
// 1. Presets combinacionais
// ---------------------------------------------------------------------------
{
  const p = preset('xor-4nand');
  const out = [sw(), sw(2), sw(1), sw(1, 2)].map((s) => (new Bench(p.ics, p.wires).run({ switches: s }).leftLeds[3] ? 1 : 0));
  check('XOR com 4 NANDs (00,01,10,11)', out, [0, 1, 1, 0]);
}
{
  const p = preset('half-adder');
  const out = [sw(), sw(2), sw(1), sw(1, 2)].map((s) => new Bench(p.ics, p.wires).run({ switches: s }).leftHex);
  check('Meio somador no display', out, ['0', '1', '1', '2']);
}

// ---------------------------------------------------------------------------
// 2. Contador do 7474 (preset)
// ---------------------------------------------------------------------------
{
  const p = preset('counter-7474');
  const b = new Bench(p.ics, p.wires);
  let clk = false;
  b.run({ switches: sw(1), clock1Hz: clk });
  const seq: string[] = [];
  for (let i = 0; i < 10; i++) {
    clk = !clk;
    const r = b.run({ switches: sw(1), clock1Hz: clk });
    if (clk) seq.push(r.rightHex);
  }
  check('Contador 2 bits conta 1,2,3,0,1', seq, ['1', '2', '3', '0', '1']);
  check('CLR (chave 1 em LO) zera o contador', b.run({ switches: sw(), clock1Hz: clk }).rightHex, '0');
}

// ---------------------------------------------------------------------------
// 3. Latch S̅R̅ com 2 NANDs do 7400 (preset da foto: 7400 na protoboard 1, col 6)
// ---------------------------------------------------------------------------
{
  const p = preset('lab-photo');
  const nand = (pin: number) => pinHole(1, 6, pin);
  const wires = [
    ...p.wires,
    W('bb:2:f:14', nand(1)), // S̅ = chave 1 -> 1A
    W('bb:2:f:23', nand(5)), // R̅ = chave 2 -> 2B
    W(nand(3), nand(4)), // Q  (1Y) -> 2A
    W(nand(6), nand(2)), // Q̅ (2Y) -> 1B
    W(nand(3), 'panel:led_L_A'), // Q
    W(nand(6), 'panel:led_L_B'), // Q̅
  ];
  const b = new Bench(p.ics, wires);
  const q = (s: Sw) => {
    const r = b.run({ switches: s });
    return `Q=${r.leftLeds[3] ? 1 : 0} Q̅=${r.leftLeds[2] ? 1 : 0}`;
  };
  check('Latch: estado inicial estável', q(sw(1, 2)), 'Q=0 Q̅=1');
  check('Latch: SET (S̅=0)', q(sw(2)), 'Q=1 Q̅=0');
  check('Latch: MANTER depois do SET', q(sw(1, 2)), 'Q=1 Q̅=0');
  check('Latch: RESET (R̅=0)', q(sw(1)), 'Q=0 Q̅=1');
  check('Latch: MANTER depois do RESET', q(sw(1, 2)), 'Q=0 Q̅=1');
  check('Latch: S̅=R̅=0 deixa Q=Q̅=1', q(sw()), 'Q=1 Q̅=1');
  const r = b.run({ switches: sw(1, 2) });
  check('Latch: realimentação detectada, sem oscilação', [r.hasFeedbackLoop, r.oscillating], [true, false]);

  const sch = extractSchematic(p.ics, wires, { ...BASE, switches: sw(1, 2) });
  const tt = generateTruthTable(p.ics, wires, { ...BASE, switches: sw(1, 2) }, sch);
  check('Latch: tabela verdade desativada (sequencial por portas)', [tt.isSequential, tt.sequentialByGates, tt.rows.length], [true, true, 0]);
}

// ---------------------------------------------------------------------------
// 4. Inversor ligado na própria entrada -> oscilador
// ---------------------------------------------------------------------------
{
  const p = preset('lab-photo');
  const wires = [...p.wires, W(pinHole(1, 16, 2), pinHole(1, 16, 1)), W(pinHole(1, 16, 2), 'panel:led_L_A')];
  const r = new Bench(p.ics, wires).run();
  check('Anel de 1 inversor é marcado como oscilando', [r.oscillating, r.hasFeedbackLoop], [true, true]);
  const xor = preset('xor-4nand');
  const r2 = new Bench(xor.ics, xor.wires).run({ switches: sw(1) });
  check('XOR comum não é marcado como realimentado', [r2.oscillating, r2.hasFeedbackLoop], [false, false]);
}

// ---------------------------------------------------------------------------
// 5. Tabela verdade e display iguais em CATHODE e ANODE
// ---------------------------------------------------------------------------
{
  const p = preset('half-adder');
  const tt = (mode: 'CATHODE' | 'ANODE') => {
    const c = { ...BASE, switches: sw(1, 2), leftCommonMode: mode };
    return generateTruthTable(p.ics, p.wires, c, extractSchematic(p.ics, p.wires, c)).rows.map((row) => row.outputBits.join(''));
  };
  check('Tabela verdade do meio somador (CATHODE)', tt('CATHODE'), tt('ANODE'));
  const r = new Bench(p.ics, p.wires).run({ switches: sw(1, 2), leftCommonMode: 'ANODE' });
  check('ANODE: display mostra 2 e LEDs acesos ficam invertidos', [r.leftHex, r.leftLeds], ['2', [false, false, false, true]]);
}

// ---------------------------------------------------------------------------
// 6. Contador ripple de 8 bits (4 x 7474) sem atraso entre estágios
// ---------------------------------------------------------------------------
{
  const cols = [2, 12, 22, 32];
  const ics: PlacedIc[] = cols.map((c, i) => ({ id: `ff${i}`, type: '7474', board: 1, startCol: c }));
  const wires: Wire[] = [W('panel:vcc', 'rail:1:vcc:3'), W('panel:gnd', 'rail:2:gnd:3')];
  for (const c of cols) {
    for (const pin of [14, 1, 4, 10, 13]) wires.push(W(pinHole(1, c, pin), 'panel:vcc')); // VCC, CLR̅, PRE̅ em 1
    wires.push(W(pinHole(1, c, 7), 'rail:2:gnd:5'));
    wires.push(W(pinHole(1, c, 6), pinHole(1, c, 2))); // 1Q̅ -> 1D (toggle)
    wires.push(W(pinHole(1, c, 8), pinHole(1, c, 12))); // 2Q̅ -> 2D (toggle)
    wires.push(W(pinHole(1, c, 6), pinHole(1, c, 11))); // 1Q̅ -> 2CLK
  }
  for (let i = 0; i < cols.length - 1; i++) wires.push(W(pinHole(1, cols[i], 8), pinHole(1, cols[i + 1], 3)));
  wires.push(W('panel:pulser_pos', pinHole(1, cols[0], 3)));

  const value = (r: SimulationResult) => {
    let v = 0;
    let k = 0;
    for (const c of cols) for (const pin of [5, 9]) v |= (levelAt(r, getIcPinHoleId(1, c, pin)) === 1 ? 1 : 0) << k++;
    return v;
  };
  const b = new Bench(ics, wires);
  b.run();
  const seq: number[] = [];
  for (let i = 0; i < 40; i++) {
    seq.push(value(b.run({ pulserPressed: true }))); // lido logo na borda de subida
    b.run({ pulserPressed: false });
  }
  check('Ripple 8 bits correto logo após cada borda (1..40)', seq, Array.from({ length: 40 }, (_, i) => i + 1));
}

console.log(failures === 0 ? '\nTodos os testes passaram.' : `\n${failures} teste(s) falharam.`);
if (failures > 0) process.exit(1);
