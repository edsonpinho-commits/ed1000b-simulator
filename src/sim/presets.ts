import { CircuitPreset, PlacedIc, Wire } from './types';

function makePowerRailWires(): Wire[] {
  return [
    // Binding posts (+5V and GND) to Rails
    { id: 'pwr-vcc-0', from: 'panel:vcc', to: 'rail:0:vcc:3', color: '#ef4444' },
    { id: 'pwr-vcc-1', from: 'rail:0:vcc:4', to: 'rail:1:vcc:4', color: '#ef4444' },
    { id: 'pwr-vcc-2', from: 'rail:1:vcc:3', to: 'rail:2:vcc:3', color: '#ef4444' },
    { id: 'pwr-gnd-0', from: 'panel:gnd', to: 'rail:0:gnd:3', color: '#1e293b' },
    { id: 'pwr-gnd-1', from: 'rail:0:gnd:5', to: 'rail:1:gnd:5', color: '#1e293b' },
    { id: 'pwr-gnd-2', from: 'rail:1:gnd:4', to: 'rail:2:gnd:4', color: '#1e293b' },
  ];
}

function makeLabPhotoIcs(): PlacedIc[] {
  return [
    { id: 'ic-7400', type: '7400', board: 1, startCol: 6 },
    { id: 'ic-7404', type: '7404', board: 1, startCol: 16 },
    { id: 'ic-7408', type: '7408', board: 1, startCol: 27 },
    { id: 'ic-7432', type: '7432', board: 1, startCol: 39 },
    { id: 'ic-7486', type: '7486', board: 1, startCol: 51 },
    { id: 'ic-7474', type: '7474', board: 0, startCol: 27 },
  ];
}

function makeLabPhotoIcPowerWires(): Wire[] {
  return [
    // 7400 (board 1, col 6..12)
    { id: 'icp-7400-v', from: 'bb:1:a:6', to: 'rail:1:vcc:6', color: '#ef4444' },
    { id: 'icp-7400-g', from: 'bb:1:j:12', to: 'rail:2:gnd:12', color: '#1e293b' },
    // 7404 (board 1, col 16..22)
    { id: 'icp-7404-v', from: 'bb:1:a:16', to: 'rail:1:vcc:16', color: '#ef4444' },
    { id: 'icp-7404-g', from: 'bb:1:j:22', to: 'rail:2:gnd:22', color: '#1e293b' },
    // 7408 (board 1, col 27..33)
    { id: 'icp-7408-v', from: 'bb:1:a:27', to: 'rail:1:vcc:27', color: '#ef4444' },
    { id: 'icp-7408-g', from: 'bb:1:j:33', to: 'rail:2:gnd:33', color: '#1e293b' },
    // 7432 (board 1, col 39..45)
    { id: 'icp-7432-v', from: 'bb:1:a:39', to: 'rail:1:vcc:39', color: '#ef4444' },
    { id: 'icp-7432-g', from: 'bb:1:j:45', to: 'rail:2:gnd:45', color: '#1e293b' },
    // 7486 (board 1, col 51..57)
    { id: 'icp-7486-v', from: 'bb:1:a:51', to: 'rail:1:vcc:51', color: '#ef4444' },
    { id: 'icp-7486-g', from: 'bb:1:j:57', to: 'rail:2:gnd:57', color: '#1e293b' },
    // 7474 (board 0, col 27..33)
    { id: 'icp-7474-v', from: 'bb:0:a:27', to: 'rail:0:vcc:27', color: '#ef4444' },
    { id: 'icp-7474-g', from: 'bb:0:j:33', to: 'rail:1:gnd:33', color: '#1e293b' },
    // Green jumpers from switches 1..5 to bottom breadboard (like the photo!)
    { id: 'sw-j-1', from: 'panel:sw1', to: 'bb:2:j:14', color: '#22c55e' },
    { id: 'sw-j-2', from: 'panel:sw2', to: 'bb:2:j:23', color: '#22c55e' },
    { id: 'sw-j-3', from: 'panel:sw3', to: 'bb:2:j:31', color: '#22c55e' },
    { id: 'sw-j-4', from: 'panel:sw4', to: 'bb:2:j:39', color: '#22c55e' },
    { id: 'sw-j-5', from: 'panel:sw5', to: 'bb:2:j:48', color: '#22c55e' },
  ];
}

export const CIRCUIT_PRESETS: CircuitPreset[] = [
  {
    id: 'lab-photo',
    name: 'Bancada do Lab (Foto)',
    subtitle: '6 CIs alimentados + 5 chaves verdes',
    description:
      'Montagem fiel à foto do laboratório: os 6 CIs da parede (7400, 7404, 7408, 7432, 7486 e 7474) já encaixados com +5V e GND e as 5 chaves conectadas na protoboard inferior.',
    ics: makeLabPhotoIcs(),
    wires: [...makePowerRailWires(), ...makeLabPhotoIcPowerWires()],
    switches: [false, false, false, false, false],
  },
  {
    id: 'xor-4nand',
    name: 'XOR com 4 NANDs (7400)',
    subtitle: '4 portas NAND do CI 7400 → X = A ⊕ B',
    description:
      'Montagem clássica da porta XOR usando apenas as 4 portas NAND do CI 7400: Chave 1 (A) e Chave 2 (B) → LED A (X). Abra "Esquemático & Tabela" para ver o diagrama igual ao livro!',
    ics: makeLabPhotoIcs(),
    wires: [
      ...makePowerRailWires(),
      ...makeLabPhotoIcPowerWires(),
      // SW1 (A: bb:2:f:14) -> 7400 Pin 1 (1A, col 6 bot) & Pin 4 (2A, col 9 bot)
      { id: 'xn-a1', from: 'bb:2:f:14', to: 'bb:1:h:6', color: '#3b82f6' },
      { id: 'xn-a2', from: 'bb:1:i:6', to: 'bb:1:i:9', color: '#3b82f6' },
      // SW2 (B: bb:2:f:23) -> 7400 Pin 2 (1B, col 7 bot) & Pin 10 (3B, col 10 top)
      { id: 'xn-b1', from: 'bb:2:f:23', to: 'bb:1:h:7', color: '#eab308' },
      { id: 'xn-b2', from: 'bb:1:g:7', to: 'bb:1:d:10', color: '#eab308' },
      // Gate 1 out Pin 3 (1Y, col 8 bot) -> Gate 2 in Pin 5 (2B, col 10 bot) & Gate 3 in Pin 9 (3A, col 11 top)
      { id: 'xn-g1-g2', from: 'bb:1:h:8', to: 'bb:1:h:10', color: '#22c55e' },
      { id: 'xn-g1-g3', from: 'bb:1:g:8', to: 'bb:1:d:11', color: '#22c55e' },
      // Gate 2 out Pin 6 (2Y, col 11 bot) -> Gate 4 in Pin 12 (4A, col 8 top)
      { id: 'xn-g2-g4', from: 'bb:1:g:11', to: 'bb:1:c:8', color: '#f97316' },
      // Gate 3 out Pin 8 (3Y, col 12 top) -> Gate 4 in Pin 13 (4B, col 7 top)
      { id: 'xn-g3-g4', from: 'bb:1:b:12', to: 'bb:1:b:7', color: '#a855f7' },
      // Gate 4 out Pin 11 (4Y, col 9 top) -> Output X (L-A)
      { id: 'xn-out', from: 'bb:1:b:9', to: 'panel:led_L_A', color: '#ef4444' },
    ],
    switches: [true, false, false, false, false],
  },
  {
    id: 'half-adder',
    name: 'Meio Somador (Half Adder)',
    subtitle: '7486 (XOR) + 7408 (AND) → Display',
    description:
      'Soma dois bits A (Chave 1) e B (Chave 2): Soma (S = A ⊕ B) vai para o LED A e Vai-Um (Cout = A · B) vai para o LED B. Veja o resultado 0, 1 ou 2 no display esquerdo!',
    ics: makeLabPhotoIcs(),
    wires: [
      ...makePowerRailWires(),
      ...makeLabPhotoIcPowerWires(),
      // SW1 (bb:2:f:14) -> 7486 pin 1 (bb:1:g:51) & 7408 pin 1 (bb:1:g:27)
      { id: 'ha-a-xor', from: 'bb:2:f:14', to: 'bb:1:h:51', color: '#3b82f6' },
      { id: 'ha-a-and', from: 'bb:2:g:14', to: 'bb:1:h:27', color: '#3b82f6' },
      // SW2 (bb:2:f:23) -> 7486 pin 2 (bb:1:g:52) & 7408 pin 2 (bb:1:g:28)
      { id: 'ha-b-xor', from: 'bb:2:f:23', to: 'bb:1:i:52', color: '#eab308' },
      { id: 'ha-b-and', from: 'bb:2:g:23', to: 'bb:1:i:28', color: '#eab308' },
      // 7486 pin 3 (Sum, col 53) -> Left Display Bit A
      { id: 'ha-sum-led', from: 'bb:1:g:53', to: 'panel:led_L_A', color: '#f97316' },
      // 7408 pin 3 (Carry, col 29) -> Left Display Bit B
      { id: 'ha-cout-led', from: 'bb:1:g:29', to: 'panel:led_L_B', color: '#a855f7' },
    ],
    switches: [true, true, false, false, false],
  },
  {
    id: 'counter-7474',
    name: 'Contador 2-Bits (7474 + 1Hz)',
    subtitle: 'Flip-Flop D em cascata contando 0→1→2→3',
    description:
      'Usa os 2 Flip-Flops do CI 7474 com clock de 1Hz para contar em binário (0, 1, 2, 3) no display direito! Abaixe a Chave 1 (LO) para zerar (CLEAR) o contador.',
    ics: makeLabPhotoIcs(),
    wires: [
      ...makePowerRailWires(),
      ...makeLabPhotoIcPowerWires(),
      // Tie 1PRE (pin 4, col 30 bot) & 2PRE (pin 10, col 31 top) to +5V
      { id: 'cnt-pre1', from: 'bb:0:j:30', to: 'rail:1:vcc:30', color: '#ef4444' },
      { id: 'cnt-pre2', from: 'bb:0:a:31', to: 'rail:0:vcc:31', color: '#ef4444' },
      // SW1 (bb:2:f:14) -> 1CLR (pin 1, col 27 bot) & 2CLR (pin 13, col 28 top)
      { id: 'cnt-clr1', from: 'bb:2:f:14', to: 'bb:0:i:27', color: '#22c55e' },
      { id: 'cnt-clr2', from: 'bb:0:h:27', to: 'bb:0:b:28', color: '#22c55e' },
      // FF1 toggle: 1Q_bar (pin 6, col 32 bot) -> 1D (pin 2, col 28 bot)
      { id: 'cnt-ff1-fb', from: 'bb:0:h:32', to: 'bb:0:h:28', color: '#eab308' },
      // Clock 1Hz -> 1CLK (pin 3, col 29 bot)
      { id: 'cnt-clk1', from: 'panel:clk1', to: 'bb:0:i:29', color: '#3b82f6' },
      // Ripple clock: 1Q_bar (pin 6, col 32 bot) -> 2CLK (pin 11, col 30 top)
      { id: 'cnt-clk2', from: 'bb:0:g:32', to: 'bb:0:d:30', color: '#3b82f6' },
      // FF2 toggle: 2Q_bar (pin 8, col 33 top) -> 2D (pin 12, col 29 top)
      { id: 'cnt-ff2-fb', from: 'bb:0:c:33', to: 'bb:0:c:29', color: '#eab308' },
      // Outputs to Right Display: 1Q (pin 5, col 31 bot) -> R-A, 2Q (pin 9, col 32 top) -> R-B
      { id: 'cnt-q1-led', from: 'bb:0:j:31', to: 'panel:led_R_A', color: '#f97316' },
      { id: 'cnt-q2-led', from: 'bb:0:b:32', to: 'panel:led_R_B', color: '#a855f7' },
    ],
    switches: [true, false, false, false, false],
  },
  {
    id: 'decade-7490',
    name: 'Contador de Década (7490 + 1Hz)',
    subtitle: 'Conta 0→9 no display direito (borda de descida)',
    description:
      'O 7490 conta de 0 a 9 na borda de DESCIDA do clock de 1Hz, com QA ligado em CKB. Chave 1 em HI zera (R0). Repare: o 7490 é alimentado no pino 5 (+5V) e no pino 10 (GND), não no 14/7!',
    ics: [{ id: 'ic-7490', type: '7490', board: 0, startCol: 27 }],
    wires: [
      ...makePowerRailWires(),
      // Power: VCC = pin 5 (bottom row, col 31), GND = pin 10 (top row, col 31)
      { id: 'dc-vcc', from: 'bb:0:j:31', to: 'rail:1:vcc:31', color: '#ef4444' },
      { id: 'dc-gnd', from: 'bb:0:a:31', to: 'rail:0:gnd:31', color: '#1e293b' },
      // R9(1) pin 6 (col 32) and R9(2) pin 7 (col 33) to GND: never force 9
      { id: 'dc-r91', from: 'bb:0:j:32', to: 'rail:1:gnd:32', color: '#1e293b' },
      { id: 'dc-r92', from: 'bb:0:j:33', to: 'rail:1:gnd:33', color: '#1e293b' },
      // R0(1) pin 2 (col 28) and R0(2) pin 3 (col 29) to Switch 1: HI resets to 0
      { id: 'dc-r0-sw', from: 'panel:sw1', to: 'bb:0:j:28', color: '#22c55e' },
      { id: 'dc-r0-link', from: 'bb:0:i:28', to: 'bb:0:i:29', color: '#22c55e' },
      // Clock 1Hz -> CKA (pin 14, top col 27); QA (pin 12, top col 29) -> CKB (pin 1, bottom col 27)
      { id: 'dc-clk', from: 'panel:clk1', to: 'bb:0:a:27', color: '#3b82f6' },
      { id: 'dc-qa-ckb', from: 'bb:0:b:29', to: 'bb:0:j:27', color: '#eab308' },
      // Outputs to the right display: QA->A, QB (pin 9, col 32)->B, QC (pin 8, col 33)->C, QD (pin 11, col 30)->D
      { id: 'dc-qa', from: 'bb:0:c:29', to: 'panel:led_R_A', color: '#f97316' },
      { id: 'dc-qb', from: 'bb:0:b:32', to: 'panel:led_R_B', color: '#a855f7' },
      { id: 'dc-qc', from: 'bb:0:b:33', to: 'panel:led_R_C', color: '#f97316' },
      { id: 'dc-qd', from: 'bb:0:b:30', to: 'panel:led_R_D', color: '#a855f7' },
    ],
    switches: [false, false, false, false, false],
  },
  {
    id: 'empty',
    name: 'Bancada Limpa (Do Zero)',
    subtitle: 'Protoboard vazia para montar tudo',
    description:
      'Comece do zero: posicione os CIs 74xx da bandeja, puxe +5V e GND dos bornes da fonte e faça todas as ligações como no laboratório.',
    ics: [],
    wires: [],
    switches: [false, false, false, false, false],
  },
];
