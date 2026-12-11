export type IcType = '7400' | '7404' | '7408' | '7432' | '7486' | '7474' | '7490';

export type LogicLevel = 'H' | 'L' | 'Z' | 'X'; // H=5V, L=0V, Z=Floating, X=Short/Contention

export type CommonMode = 'CATHODE' | 'ANODE';

export type WireColor =
  | '#ef4444' // Red (+5V)
  | '#1e293b' // Black (GND)
  | '#22c55e' // Green
  | '#eab308' // Yellow
  | '#3b82f6' // Blue
  | '#f97316' // Orange
  | '#a855f7' // Purple
  | '#e2e8f0'; // White

export interface PlacedIc {
  id: string;
  type: IcType;
  board: 0 | 1 | 2; // 0=Top, 1=Middle, 2=Bottom
  startCol: number; // 1..57 (occupies startCol .. startCol+6, 7 columns wide)
  burned?: boolean;
  burnReason?: string;
}

export interface Wire {
  id: string;
  from: string; // Node ID (e.g. 'bb:1:e:10' or 'rail:1:vcc:5' or 'panel:sw1')
  to: string;
  color: string;
}

export interface FlipFlopInternalState {
  q1: 0 | 1;
  q1Bar: 0 | 1;
  prevClk1: 0 | 1;
  q2: 0 | 1;
  q2Bar: 0 | 1;
  prevClk2: 0 | 1;
}

/** 7490: divide-by-2 (QA, clock CKA) + divide-by-5 (QB QC QD, clock CKB), both on the falling edge. */
export interface Counter7490State {
  kind: '7490';
  qa: 0 | 1;
  m5: 0 | 1 | 2 | 3 | 4; // QD QC QB as a binary number (0..4)
  prevCkA: 0 | 1;
  prevCkB: 0 | 1;
}

/** Memory of a sequential IC (7474 or 7490). */
export type SequentialState = FlipFlopInternalState | Counter7490State;

export interface LabControlsState {
  powerOn: boolean;
  switches: [boolean, boolean, boolean, boolean, boolean]; // SW1..SW5 (true = HI, false = LO)
  pulserPressed: boolean; // Debounced pulser (bottom-right)
  momentaryPressed: boolean; // SPST push button (bottom-left)
  leftCommonMode: CommonMode;
  rightCommonMode: CommonMode;
  pot10k: number; // 0..1
  pot500k: number; // 0..1
  clock1Hz: boolean;
  clock10Hz: boolean;
  clock100Hz: boolean;
  ac5v: boolean;
  ttlFloatingHigh: boolean;
  ffRandomPowerUp?: boolean; // 7474 powers up in a pseudo-random state (like the real chip)
  powerUpSeed?: number; // changes every time the bench is switched on
}

export interface SimulationResult {
  nodeStates: Map<string, LogicLevel>; // electrical groupId -> LogicLevel
  holeGroupMap: Map<string, string>; // hole/jack ID -> groupId
  icPowered: Map<string, { powered: boolean; vccOk: boolean; gndOk: boolean }>;
  newlyBurnedIcs: Map<string, string>; // ic.id -> didactic reason why it burned
  overload: boolean;
  overloadReason: string | null;
  leftLeds: [boolean, boolean, boolean, boolean]; // [D, C, B, A] lit state
  rightLeds: [boolean, boolean, boolean, boolean]; // [D, C, B, A] lit state
  leftHex: string; // '0'..'F' or '-'
  rightHex: string; // '0'..'F' or '-'
  buzzerActive: boolean;
  voltmeterV: number; // 0..15V
  ammeterA: number; // 0..1A
  nextFlipFlopStates: Map<string, SequentialState>; // 7474 and 7490 states by ic.id
  nextGateOutputs: Map<string, 0 | 1>; // `${ic.id}:${pin}` -> last gate output (memory for gate latches)
  oscillating: boolean; // combinational logic never settled (e.g. inverter wired to its own input)
  hasFeedbackLoop: boolean; // a gate output feeds back to its own input through gates (latch/oscillator)
  raceCondition: boolean; // a gate loop could settle in two different states depending on gate speed
}

export interface PinDefinition {
  pin: number; // 1..14
  name: string;
  role: 'input' | 'output' | 'vcc' | 'gnd' | 'nc'; // nc = not connected inside the chip
  description: string;
}

export interface IcDefinition {
  type: IcType;
  shortName: string;
  fullName: string;
  gateType: string;
  description: string;
  accentColor: string;
  pins: PinDefinition[];
}

export interface CircuitPreset {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  ics: PlacedIc[];
  wires: Wire[];
  switches?: [boolean, boolean, boolean, boolean, boolean];
}
