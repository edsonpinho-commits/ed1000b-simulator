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
import { extractSchematic, generateTruthTable, minimizeSop } from '../src/sim/schematic';
import type {
  SequentialState,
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
  ff = new Map<string, SequentialState>();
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

// ---------------------------------------------------------------------------
// 7. Voltímetro com tensões típicas de 74LS e potenciômetro com limiar TTL
// ---------------------------------------------------------------------------
{
  const p = preset('xor-4nand');
  const vm = (extra: Wire[], c: Partial<LabControlsState> = {}) =>
    Number(new Bench(p.ics, [...p.wires, W('panel:vm_neg', 'panel:gnd'), ...extra]).run(c).voltmeterV.toFixed(2));
  // saída do XOR (pino 11 do 7400 na col 6 -> furo de cima da col 9)
  check('Voltímetro: saída HIGH de CI ≈ 3,4 V', vm([W('bb:1:a:9', 'panel:vm_pos')], { switches: sw(1) }), 3.4);
  check('Voltímetro: saída LOW de CI ≈ 0,2 V', vm([W('bb:1:a:9', 'panel:vm_pos')], { switches: sw() }), 0.2);
  check('Voltímetro: +5V do painel = 5 V', vm([W('panel:vcc', 'panel:vm_pos')]), 5);
  // entrada solta do 7404 (pino 3, col 16+2=18 embaixo)
  check('Voltímetro: entrada TTL solta ≈ 1,5 V', vm([W('bb:1:j:18', 'panel:vm_pos')]), 1.5);

  const pot = (pos: number) => {
    const w = [W('panel:pot10k_1', 'panel:vcc'), W('panel:pot10k_2', 'panel:gnd'), W('panel:pot10k_w', 'panel:vm_pos'), W('panel:pot10k_w', 'panel:led_R_A')];
    const r = new Bench(p.ics, [...p.wires, W('panel:vm_neg', 'panel:gnd'), ...w]).run({ pot10k: pos });
    return [Number(r.voltmeterV.toFixed(2)), r.rightLeds[3] ? 1 : 0];
  };
  check('Potenciômetro a 1,0 V: voltímetro mostra 1 V e é LOW', pot(0.8), [1, 0]);
  check('Potenciômetro a 1,5 V: já é HIGH (limiar ~1,3 V)', pot(0.7), [1.5, 1]);
}

// ---------------------------------------------------------------------------
// 8. 7474 com estado aleatório ao ligar
// ---------------------------------------------------------------------------
{
  const p = preset('counter-7474');
  const startValue = (seed: number) =>
    new Bench(p.ics, p.wires).run({ switches: sw(1), ffRandomPowerUp: true, powerUpSeed: seed }).rightHex;
  check('Desligado: 7474 sempre liga com Q=0', new Bench(p.ics, p.wires).run({ switches: sw(1) }).rightHex, '0');
  check('Mesma semente -> mesmo estado (simulação pura)', startValue(123), startValue(123));
  const seen = new Set(Array.from({ length: 40 }, (_, i) => startValue(i)));
  check('Sementes diferentes geram os 4 estados possíveis', [...seen].sort(), ['0', '1', '2', '3']);
}

// ---------------------------------------------------------------------------
// 9. Condição de corrida no latch S̅R̅ (S̅ e R̅ ligados na mesma chave)
// ---------------------------------------------------------------------------
{
  const p = preset('lab-photo');
  const nand = (pin: number) => pinHole(1, 6, pin);
  const wires = [
    ...p.wires,
    W('bb:2:f:14', nand(1)),
    W('bb:2:g:14', nand(5)), // R̅ também na chave 1
    W(nand(3), nand(4)),
    W(nand(6), nand(2)),
  ];
  const b = new Bench(p.ics, wires);
  b.run({ switches: sw(1) }); // ligou: estado inicial
  const forced = b.run({ switches: sw() }); // S̅=R̅=0 -> Q=Q̅=1, sem corrida
  const released = b.run({ switches: sw(1) }); // S̅ e R̅ voltam juntos para 1
  const hold = b.run({ switches: sw(1) });
  check('Corrida: S̅=R̅=0 não é corrida', forced.raceCondition, false);
  check('Corrida: S̅ e R̅ voltando juntos para 1 é detectado', released.raceCondition, true);
  check('Corrida: depois de estabilizar, sem aviso novo', hold.raceCondition, false);

  const xor = preset('xor-4nand');
  check('Circuito sem laço nunca acusa corrida', new Bench(xor.ics, xor.wires).run({ switches: sw(1, 2) }).raceCondition, false);
}

// ---------------------------------------------------------------------------
// 10. Expressão mínima (Quine-McCluskey)
// ---------------------------------------------------------------------------
{
  const fmt = (n: number, minterms: number[]) =>
    minimizeSop(n, minterms)
      .map(({ value, dc }) =>
        ['A', 'B', 'C', 'D']
          .slice(0, n)
          .map((l, i) => {
            const bit = n - 1 - i;
            return (dc >> bit) & 1 ? '' : (value >> bit) & 1 ? l : `${l}'`;
          })
          .join('')
      )
      .sort()
      .join(' + ');
  check('Maioria de 3 entradas = AB + AC + BC', fmt(3, [3, 5, 6, 7]), 'AB + AC + BC');
  check('Σm(0,2,8,10) de 4 entradas = B\'D\'', fmt(4, [0, 2, 8, 10]), "B'D'");
  check('Σm(1,3,5,7) = C', fmt(3, [1, 3, 5, 7]), 'C');

  const p = preset('half-adder');
  const c = { ...BASE, switches: sw(1, 2) };
  const tt = generateTruthTable(p.ics, p.wires, c, extractSchematic(p.ics, p.wires, c));
  check('Meio somador: forma mínima só aparece onde acrescenta algo', tt.minimalExpressions, [tt.expressions[0], 'X = A̅·B + A·B̅']);
}

// ---------------------------------------------------------------------------
// 11. Estabilidade do jeito que o App usa o motor: simula, guarda a memória e
//     simula de novo. Na 2ª rodada a memória não pode mudar (senão a tela entra em laço).
// ---------------------------------------------------------------------------
{
  const settles = (ics: PlacedIc[], wires: Wire[], steps: Array<Partial<LabControlsState>>) => {
    let ff = new Map<string, SequentialState>();
    let gates = new Map<string, 0 | 1>();
    let worst = 0;
    for (const c of steps) {
      let rounds = 0;
      for (;;) {
        const r = simulateCircuit(ics, wires, { ...BASE, ...c }, ff, gates);
        const same =
          JSON.stringify([...r.nextGateOutputs].sort()) === JSON.stringify([...gates].sort()) &&
          JSON.stringify([...r.nextFlipFlopStates].sort()) === JSON.stringify([...ff].sort());
        rounds++;
        if (same || rounds > 5) break;
        ff = r.nextFlipFlopStates;
        gates = r.nextGateOutputs;
      }
      worst = Math.max(worst, rounds);
    }
    return worst;
  };
  const photo = preset('lab-photo');
  const ring = [...photo.wires, W(pinHole(1, 16, 2), pinHole(1, 16, 1))];
  check('Oscilador: memória estável (sem laço de renderização)', settles(photo.ics, ring, [{}, { switches: sw(1) }, {}]) <= 2, true);
  // anel de 3 inversores do 7404 (col 16): 2->3, 4->5, 6->1
  const ring3 = [...photo.wires, W(pinHole(1, 16, 2), pinHole(1, 16, 3)), W(pinHole(1, 16, 4), pinHole(1, 16, 5)), W(pinHole(1, 16, 6), pinHole(1, 16, 1))];
  check('Anel de 3 inversores: oscila e memória estável', [new Bench(photo.ics, ring3).run().oscillating, settles(photo.ics, ring3, [{}, {}, {}]) <= 2], [true, true]);
  const nand = (pin: number) => pinHole(1, 6, pin);
  const latch = [...photo.wires, W('bb:2:f:14', nand(1)), W('bb:2:f:23', nand(5)), W(nand(3), nand(4)), W(nand(6), nand(2))];
  check(
    'Latch: memória estável em SET/MANTER/RESET',
    settles(photo.ics, latch, [{ switches: sw(1, 2) }, { switches: sw(2) }, { switches: sw(1, 2) }, { switches: sw(1) }]) <= 2,
    true
  );
  const cnt = preset('counter-7474');
  const clockSteps = Array.from({ length: 12 }, (_, i) => ({ switches: sw(1), clock1Hz: i % 2 === 1 }));
  check('Contador: memória estável a cada borda', settles(cnt.ics, cnt.wires, clockSteps) <= 2, true);
  check('Desligado/curto: memória estável', settles(cnt.ics, [...cnt.wires, W('panel:vcc', 'panel:gnd')], [{}, { powerOn: false }, {}]) <= 2, true);
}

// ---------------------------------------------------------------------------
// 12. 7490 — contador de década (alimentação nos pinos 5 e 10, borda de descida)
// ---------------------------------------------------------------------------
{
  const p = preset('decade-7490');
  const b = new Bench(p.ics, p.wires);
  let clk = false;
  b.run({ clock1Hz: clk });
  const seq: string[] = [];
  for (let i = 0; i < 24; i++) {
    clk = !clk;
    const r = b.run({ clock1Hz: clk });
    seq.push(r.rightHex);
  }
  // subida não muda nada, descida avança: 0,1,1,2,2,...
  check('7490: só conta na descida do clock', seq.slice(0, 6), ['0', '1', '1', '2', '2', '3']);
  check('7490: BCD de 0 a 9 e volta para 0', seq.filter((_, i) => i % 2 === 1).slice(0, 11), ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '1']);
  check('7490: R0 (chave 1 em HI) zera', b.run({ clock1Hz: clk, switches: sw(1) }).rightHex, '0');
  const r = b.run({ clock1Hz: clk, switches: sw(1) });
  check('7490 alimentado pelos pinos 5/10', r.icPowered.get('ic-7490')?.powered, true);

  // Alimentado errado (14/7, como os outros CIs) -> não funciona
  const wrong = [
    ...p.wires.filter((w) => w.id !== 'dc-vcc' && w.id !== 'dc-gnd'),
    W(getIcPinHoleId(0, 27, 14).replace(':e:', ':d:'), 'panel:vcc'),
    W(getIcPinHoleId(0, 27, 7).replace(':f:', ':g:'), 'panel:gnd'),
  ];
  check('7490 ligado em 14/7 fica sem alimentação', new Bench(p.ics, wrong).run().icPowered.get('ic-7490')?.powered, false);

  // Alimentação invertida nos pinos 5/10 queima
  const reversed = [
    ...p.wires.filter((w) => w.id !== 'dc-vcc' && w.id !== 'dc-gnd'),
    W('bb:0:i:31', 'panel:gnd'),
    W('bb:0:b:31', 'panel:vcc'),
  ];
  check('7490 com +5V no pino 10 e GND no 5 queima', new Bench(p.ics, reversed).run().newlyBurnedIcs.has('ic-7490'), true);

  // R0 soltos (TTL: valem 1) -> contador travado em 0
  const floatingR0 = p.wires.filter((w) => w.id !== 'dc-r0-sw' && w.id !== 'dc-r0-link');
  const fb = new Bench(p.ics, floatingR0);
  let c2 = false;
  fb.run({ clock1Hz: c2 });
  const stuck: string[] = [];
  for (let i = 0; i < 6; i++) {
    c2 = !c2;
    stuck.push(fb.run({ clock1Hz: c2 }).rightHex);
  }
  check('7490 com R0 soltos fica travado em 0 (TTL: entrada solta = 1)', [...new Set(stuck)], ['0']);

  // R9 tem prioridade sobre R0: R9(1)=R9(2)=1 (chave 2) com R0 em 1 (chave 1) -> 9
  const r9 = [
    ...p.wires.filter((w) => w.id !== 'dc-r91' && w.id !== 'dc-r92'),
    W('panel:sw2', 'bb:0:i:32'),
    W('bb:0:h:32', 'bb:0:h:33'),
  ];
  check('7490: R9 força 9 e tem prioridade sobre R0', new Bench(p.ics, r9).run({ switches: sw(1, 2) }).rightHex, '9');

  // Divisor por 5 sozinho: clock no CKB, QA parado
  const div5 = [
    ...p.wires.filter((w) => w.id !== 'dc-clk' && w.id !== 'dc-qa-ckb'),
    W('panel:clk1', 'bb:0:i:27'),
  ];
  const d5 = new Bench(p.ics, div5);
  let c3 = false;
  d5.run({ clock1Hz: c3 });
  const m5: string[] = [];
  for (let i = 0; i < 12; i++) {
    c3 = !c3;
    const res = d5.run({ clock1Hz: c3 });
    if (!c3) m5.push(String(Number.parseInt(res.rightHex, 16) >> 1)); // QD QC QB
  }
  check('7490: divisor por 5 (QD QC QB) conta 1,2,3,4,0', m5, ['1', '2', '3', '4', '0', '1']);

  // Truncamento pelo R0 (contagem até 3: QA e QB nas entradas R0) -> 0,1,2,0,...
  const mod3 = [
    ...p.wires.filter((w) => w.id !== 'dc-r0-sw' && w.id !== 'dc-r0-link'),
    W('bb:0:d:29', 'bb:0:i:28'), // QA -> R0(1)
    W('bb:0:d:32', 'bb:0:i:29'), // QB -> R0(2)
  ];
  const m3 = new Bench(p.ics, mod3);
  let c4 = false;
  m3.run({ clock1Hz: c4 });
  const seq3: string[] = [];
  for (let i = 0; i < 14; i++) {
    c4 = !c4;
    const res = m3.run({ clock1Hz: c4 });
    if (!c4) seq3.push(res.rightHex);
  }
  check('7490: reset assíncrono pelas saídas (módulo 3)', seq3, ['1', '2', '0', '1', '2', '0', '1']);

  // Esquemático reconhece o 7490 como bloco sequencial
  const c = { ...BASE };
  const sch = extractSchematic(p.ics, p.wires, c);
  check('Esquemático: 7490 vira bloco e o circuito é sequencial', [sch.gates.some((g) => g.kind === 'CNT'), sch.hasSequential], [true, true]);
}

// ---------------------------------------------------------------------------
// 13. 7474 ripple com CLR realimentado (módulo 3): a borda criada pelo próprio CLR é ignorada
// ---------------------------------------------------------------------------
{
  const p = preset('counter-7474');
  // troca o CLR pela chave 1 por NAND(1Q, 2Q) do 7400 (protoboard 1, col 6)
  const nand = (pin: number) => pinHole(1, 6, pin);
  const wires = [
    ...p.wires.filter((w) => w.id !== 'cnt-clr1'),
    ...preset('lab-photo').wires.filter((w) => w.id.startsWith('icp-7400') || w.id.startsWith('pwr-')),
    W('bb:0:g:31', nand(1)), // 1Q -> NAND
    W('bb:0:a:32', nand(2)), // 2Q -> NAND
    W(nand(3), 'bb:0:g:27'), // NAND -> 1CLR̅ (e 2CLR̅ pelo fio cnt-clr2)
  ];
  const ics = [...p.ics];
  const b = new Bench(ics, wires);
  let clk = false;
  b.run({ clock1Hz: clk });
  const seq: string[] = [];
  for (let i = 0; i < 14; i++) {
    clk = !clk;
    const r = b.run({ clock1Hz: clk });
    if (clk) seq.push(r.rightHex);
  }
  check('7474 ripple módulo 3 com CLR pelas saídas: 1,2,0,…', seq, ['1', '2', '0', '1', '2', '0', '1']);
}

console.log(failures === 0 ? '\nTodos os testes passaram.' : `\n${failures} teste(s) falharam.`);
if (failures > 0) process.exit(1);
