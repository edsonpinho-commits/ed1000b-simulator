export const CANVAS_WIDTH = 1320;
export const CANVAS_HEIGHT = 820;

export const BB_COLS = 63;
export const COL_PITCH = 13.4;
export const BB_START_X = 255;

export const ROW_PITCH = 12;

export const TOP_ROWS = ['a', 'b', 'c', 'd', 'e'] as const;
export const BOTTOM_ROWS = ['f', 'g', 'h', 'i', 'j'] as const;
export const ALL_ROWS = [...TOP_ROWS, ...BOTTOM_ROWS] as const;
export type BreadboardRow = (typeof ALL_ROWS)[number];

export interface BoardGeometry {
  board: 0 | 1 | 2;
  topY: number; // outer white plastic top
  bottomY: number; // outer white plastic bottom
  rowY: Record<BreadboardRow, number>;
  trenchCenterY: number;
}

export interface RailGeometry {
  rail: 0 | 1 | 2;
  topY: number;
  bottomY: number;
  vccY: number;
  gndY: number;
  topIsGnd: boolean; // Rail 0 has blue(-) on top, red(+) below; Rails 1 & 2 have red(+) on top, blue(-) below
}

export const RAILS: RailGeometry[] = [
  { rail: 0, topY: 150, bottomY: 180, gndY: 159, vccY: 171, topIsGnd: true },
  { rail: 1, topY: 320, bottomY: 350, vccY: 329, gndY: 341, topIsGnd: false },
  { rail: 2, topY: 488, bottomY: 518, vccY: 497, gndY: 509, topIsGnd: false },
];

function makeBoard(board: 0 | 1 | 2, aY: number): BoardGeometry {
  const rowY: Record<BreadboardRow, number> = {
    a: aY,
    b: aY + ROW_PITCH,
    c: aY + ROW_PITCH * 2,
    d: aY + ROW_PITCH * 3,
    e: aY + ROW_PITCH * 4,
    f: aY + ROW_PITCH * 4 + 24,
    g: aY + ROW_PITCH * 5 + 24,
    h: aY + ROW_PITCH * 6 + 24,
    i: aY + ROW_PITCH * 7 + 24,
    j: aY + ROW_PITCH * 8 + 24,
  };
  return {
    board,
    topY: aY - 11,
    bottomY: rowY.j + 11,
    rowY,
    trenchCenterY: (rowY.e + rowY.f) / 2,
  };
}

export const BOARDS: BoardGeometry[] = [
  makeBoard(0, 194),
  makeBoard(1, 362),
  makeBoard(2, 530),
];

// 10 groups of 5 holes (50 holes per power rail), centered over columns 1..63
export const RAIL_HOLE_COLS: number[] = [];
for (let g = 0; g < 10; g++) {
  const start = 3 + g * 6;
  for (let i = 0; i < 5; i++) {
    RAIL_HOLE_COLS.push(start + i);
  }
}

export function colToX(col: number): number {
  return BB_START_X + (col - 1) * COL_PITCH;
}

export interface PanelJack {
  id: string;
  label: string;
  x: number;
  y: number;
  color: 'yellow' | 'red' | 'black' | 'green' | 'blue';
  kind: 'binding' | 'socket';
  description: string;
}

export const PANEL_JACKS: PanelJack[] = [
  // Left side binding posts (Power Supply)
  { id: 'panel:vcc', label: '+5V', x: 178, y: 274, color: 'red', kind: 'binding', description: 'Fonte DC +5V Regulada (Vermelho)' },
  { id: 'panel:gnd', label: 'GND', x: 178, y: 318, color: 'black', kind: 'binding', description: 'Terra / GND 0V (Preto)' },
  { id: 'panel:gnd2', label: 'COM', x: 178, y: 362, color: 'green', kind: 'binding', description: 'Referência Terra Auxiliar (Verde)' },

  // Left side 500kΩ pot jacks
  { id: 'panel:pot500k_1', label: '500k A', x: 132, y: 422, color: 'yellow', kind: 'socket', description: 'Potenciômetro 500kΩ — Terminal 1' },
  { id: 'panel:pot500k_w', label: '500k W', x: 132, y: 454, color: 'yellow', kind: 'socket', description: 'Potenciômetro 500kΩ — Cursor Central' },
  { id: 'panel:pot500k_2', label: '500k B', x: 132, y: 486, color: 'black', kind: 'socket', description: 'Potenciômetro 500kΩ — Terminal 2' },

  // Left side AC5V & BUZZER
  { id: 'panel:ac5v', label: 'AC5V', x: 176, y: 542, color: 'yellow', kind: 'socket', description: 'Sinal AC 5V (no simulador: onda quadrada de ~25 Hz, limite do navegador)' },
  { id: 'panel:buzzer', label: 'BUZZER', x: 112, y: 542, color: 'red', kind: 'socket', description: 'Buzzer Sonoro (Ativa em HIGH / +5V)' },

  // Right side Voltmeter probe jacks
  { id: 'panel:vm_pos', label: 'V+', x: 1152, y: 294, color: 'red', kind: 'socket', description: 'Voltímetro DC — Ponta Positiva (+)' },
  { id: 'panel:vm_neg', label: 'V-', x: 1244, y: 294, color: 'black', kind: 'socket', description: 'Voltímetro DC — Ponta Negativa (-)' },

  // Right side 10kΩ pot jacks
  { id: 'panel:pot10k_1', label: '10k A', x: 1152, y: 430, color: 'yellow', kind: 'socket', description: 'Potenciômetro 10kΩ — Terminal 1' },
  { id: 'panel:pot10k_w', label: '10k W', x: 1198, y: 430, color: 'yellow', kind: 'socket', description: 'Potenciômetro 10kΩ — Cursor Central' },
  { id: 'panel:pot10k_2', label: '10k B', x: 1244, y: 430, color: 'black', kind: 'socket', description: 'Potenciômetro 10kΩ — Terminal 2' },

  // Right side Clock outputs
  { id: 'panel:clk1', label: '1Hz', x: 1168, y: 516, color: 'yellow', kind: 'socket', description: 'Gerador de Clock — 1 Hz (1 pulso/seg)' },
  { id: 'panel:clk10', label: '10Hz', x: 1168, y: 562, color: 'yellow', kind: 'socket', description: 'Gerador de Clock — 10 Hz' },
  { id: 'panel:clk100', label: '100Hz', x: 1168, y: 608, color: 'yellow', kind: 'socket', description: 'Gerador de Clock — 100 Hz (no simulador roda a ~25 Hz, limite do navegador)' },

  // Top bar: Left 4 LED indicator jacks (D, C, B, A)
  { id: 'panel:led_L_D', label: 'L-D', x: 356, y: 110, color: 'yellow', kind: 'socket', description: 'Display Esquerdo — Bit D (MSB / 8)' },
  { id: 'panel:led_L_C', label: 'L-C', x: 422, y: 110, color: 'yellow', kind: 'socket', description: 'Display Esquerdo — Bit C (4)' },
  { id: 'panel:led_L_B', label: 'L-B', x: 488, y: 110, color: 'yellow', kind: 'socket', description: 'Display Esquerdo — Bit B (2)' },
  { id: 'panel:led_L_A', label: 'L-A', x: 554, y: 110, color: 'yellow', kind: 'socket', description: 'Display Esquerdo — Bit A (LSB / 1)' },

  // Top bar: Right 4 LED indicator jacks (D, C, B, A)
  { id: 'panel:led_R_D', label: 'R-D', x: 786, y: 110, color: 'yellow', kind: 'socket', description: 'Display Direito — Bit D (MSB / 8)' },
  { id: 'panel:led_R_C', label: 'R-C', x: 852, y: 110, color: 'yellow', kind: 'socket', description: 'Display Direito — Bit C (4)' },
  { id: 'panel:led_R_B', label: 'R-B', x: 918, y: 110, color: 'yellow', kind: 'socket', description: 'Display Direito — Bit B (2)' },
  { id: 'panel:led_R_A', label: 'R-A', x: 984, y: 110, color: 'yellow', kind: 'socket', description: 'Display Direito — Bit A (LSB / 1)' },

  // Bottom bar: Left momentary pushbutton SPST (2 jacks)
  { id: 'panel:pb1_a', label: 'PB-A', x: 282, y: 708, color: 'yellow', kind: 'socket', description: 'Botão Momentâneo (NA) — Terminal A' },
  { id: 'panel:pb1_b', label: 'PB-B', x: 334, y: 708, color: 'yellow', kind: 'socket', description: 'Botão Momentâneo (NA) — Terminal B' },

  // Bottom bar: 5 Logic Switches (1..5)
  { id: 'panel:sw1', label: 'SW1', x: 432, y: 708, color: 'yellow', kind: 'socket', description: 'Chave Lógica 1 (HI=+5V / LO=0V) [Tecla 1]' },
  { id: 'panel:sw2', label: 'SW2', x: 544, y: 708, color: 'yellow', kind: 'socket', description: 'Chave Lógica 2 (HI=+5V / LO=0V) [Tecla 2]' },
  { id: 'panel:sw3', label: 'SW3', x: 656, y: 708, color: 'yellow', kind: 'socket', description: 'Chave Lógica 3 (HI=+5V / LO=0V) [Tecla 3]' },
  { id: 'panel:sw4', label: 'SW4', x: 768, y: 708, color: 'yellow', kind: 'socket', description: 'Chave Lógica 4 (HI=+5V / LO=0V) [Tecla 4]' },
  { id: 'panel:sw5', label: 'SW5', x: 880, y: 708, color: 'yellow', kind: 'socket', description: 'Chave Lógica 5 (HI=+5V / LO=0V) [Tecla 5]' },

  // Bottom bar: Right Debounced Pulser (rising & falling outputs)
  { id: 'panel:pulser_pos', label: 'PUL+', x: 992, y: 708, color: 'yellow', kind: 'socket', description: 'Pulso Lógico Positivo (_|- : 0→1 ao clicar) [Espaço]' },
  { id: 'panel:pulser_neg', label: 'PUL-', x: 1052, y: 708, color: 'blue', kind: 'socket', description: 'Pulso Lógico Negativo (|-_ : 1→0 ao clicar) [Espaço]' },
];

export const PANEL_JACK_MAP = new Map<string, PanelJack>(
  PANEL_JACKS.map((j) => [j.id, j])
);

export function makeBbHoleId(board: 0 | 1 | 2, row: BreadboardRow, col: number): string {
  return `bb:${board}:${row}:${col}`;
}

export function makeRailHoleId(rail: 0 | 1 | 2, polarity: 'vcc' | 'gnd', col: number): string {
  return `rail:${rail}:${polarity}:${col}`;
}

export function getNodeCoords(nodeId: string): { x: number; y: number } | null {
  if (nodeId.startsWith('panel:')) {
    const j = PANEL_JACK_MAP.get(nodeId);
    return j ? { x: j.x, y: j.y } : null;
  }
  if (nodeId.startsWith('bb:')) {
    const parts = nodeId.split(':');
    const boardIdx = Number(parts[1]) as 0 | 1 | 2;
    const row = parts[2] as BreadboardRow;
    const col = Number(parts[3]);
    const b = BOARDS[boardIdx];
    if (!b || b.rowY[row] === undefined || col < 1 || col > BB_COLS) return null;
    return { x: colToX(col), y: b.rowY[row] };
  }
  if (nodeId.startsWith('rail:')) {
    const parts = nodeId.split(':');
    const railIdx = Number(parts[1]) as 0 | 1 | 2;
    const polarity = parts[2] as 'vcc' | 'gnd';
    const col = Number(parts[3]);
    const r = RAILS[railIdx];
    if (!r) return null;
    return { x: colToX(col), y: polarity === 'vcc' ? r.vccY : r.gndY };
  }
  return null;
}

/**
 * Returns the electrical strip ID for any breadboard hole or rail hole.
 * - Top 5 holes (a..e) in the same board+col share strip `strip:B:top:COL`
 * - Bottom 5 holes (f..j) in the same board+col share strip `strip:B:bot:COL`
 * - Power rail holes share strip `railstrip:R:vcc` or `railstrip:R:gnd`
 * - Panel jacks are their own unique terminal ID
 */
export function getElectricalGroup(nodeId: string): string {
  if (nodeId.startsWith('bb:')) {
    const parts = nodeId.split(':');
    const board = parts[1];
    const row = parts[2] as BreadboardRow;
    const col = parts[3];
    const half = (TOP_ROWS as readonly string[]).includes(row) ? 'top' : 'bot';
    return `strip:${board}:${half}:${col}`;
  }
  if (nodeId.startsWith('rail:')) {
    const parts = nodeId.split(':');
    const rail = parts[1];
    const polarity = parts[2];
    return `railstrip:${rail}:${polarity}`;
  }
  return nodeId;
}

/**
 * For a DIP-14 IC placed at (board, startCol), returns the breadboard hole ID
 * corresponding to pin 1..14 (notch on left):
 *   Pins 1..7  -> row 'f', cols startCol .. startCol+6
 *   Pins 14..8 -> row 'e', cols startCol .. startCol+6
 */
export function getIcPinHoleId(board: 0 | 1 | 2, startCol: number, pin: number): string {
  if (pin >= 1 && pin <= 7) {
    return makeBbHoleId(board, 'f', startCol + (pin - 1));
  }
  // pin 14 -> startCol, pin 13 -> startCol+1, ..., pin 8 -> startCol+6
  return makeBbHoleId(board, 'e', startCol + (14 - pin));
}

export function getNodeFriendlyName(nodeId: string): string {
  if (nodeId.startsWith('panel:')) {
    const j = PANEL_JACK_MAP.get(nodeId);
    return j ? `${j.label} (${j.description})` : nodeId;
  }
  if (nodeId.startsWith('bb:')) {
    const [, b, r, c] = nodeId.split(':');
    const boardName = b === '0' ? 'Proto Superior' : b === '1' ? 'Proto Central' : 'Proto Inferior';
    return `${boardName} — Linha ${r.toUpperCase()}, Coluna ${c}`;
  }
  if (nodeId.startsWith('rail:')) {
    const [, r, pol, c] = nodeId.split(':');
    const railName = r === '0' ? 'Barramento Superior' : r === '1' ? 'Barramento Central' : 'Barramento Inferior';
    return `${railName} ${pol === 'vcc' ? '(+ Vermelho)' : '(- Azul)'}, Col ${c}`;
  }
  return nodeId;
}
