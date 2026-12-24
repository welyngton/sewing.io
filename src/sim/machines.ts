export type MachineId =
  | 'croche' | 'trico' | 'pontocruz' | 'tear' | 'pedal'
  | 'jacquard' | 'domestica' | 'bordadeira' | 'overloque' | 'industrial';

export interface Machine {
  id: MachineId;
  name: string;
  era: string;
  stitch: string;
  /** Unidades do mundo por segundo. */
  speed: number;
  /** Radianos por segundo. */
  turn: number;
  /** Quantas células a linha alarga para cada lado ao fechar uma área. */
  yarn: number;
  /** Raio do retalho inicial, em células. */
  start: number;
  /** Índice da textura no atlas (0 é o linho cru). */
  pattern: number;
  /** Agulhas soltas giram com a direção; máquinas só espelham. */
  rotates: boolean;
}

export const MACHINES: readonly Machine[] = [
  { id: 'croche', name: 'Agulha de crochê', era: 'Feito à mão', stitch: 'Ponto leque', speed: 158, turn: 7, yarn: 3, start: 8, pattern: 1, rotates: true },
  { id: 'trico', name: 'Agulhas de tricô', era: 'Feito à mão', stitch: 'Ponto meia', speed: 164, turn: 6.6, yarn: 2, start: 7, pattern: 2, rotates: true },
  { id: 'pontocruz', name: 'Agulha de bordar', era: 'Feito à mão', stitch: 'Ponto cruz', speed: 174, turn: 7.2, yarn: 2, start: 7, pattern: 3, rotates: true },
  { id: 'tear', name: 'Tear manual', era: 'Tecelagem', stitch: 'Trama simples', speed: 182, turn: 4.2, yarn: 2, start: 7, pattern: 4, rotates: false },
  { id: 'pedal', name: 'Máquina de pedal', era: 'Antiga', stitch: 'Matelassê', speed: 194, turn: 5, yarn: 2, start: 6, pattern: 5, rotates: false },
  { id: 'jacquard', name: 'Tear jacquard', era: 'Tecelagem', stitch: 'Damasco', speed: 202, turn: 4, yarn: 2, start: 6, pattern: 10, rotates: false },
  { id: 'domestica', name: 'Máquina doméstica', era: 'Moderna', stitch: 'Zigue-zague', speed: 210, turn: 5.4, yarn: 1, start: 6, pattern: 6, rotates: false },
  { id: 'bordadeira', name: 'Bordadeira digital', era: 'Moderna', stitch: 'Bordado cheio', speed: 218, turn: 5, yarn: 1, start: 5, pattern: 8, rotates: false },
  { id: 'overloque', name: 'Overloque', era: 'Industrial', stitch: 'Overloque', speed: 232, turn: 4.6, yarn: 0, start: 5, pattern: 7, rotates: false },
  { id: 'industrial', name: 'Reta industrial', era: 'Industrial', stitch: 'Pesponto duplo no jeans', speed: 246, turn: 4.2, yarn: 0, start: 5, pattern: 9, rotates: false },
];

export interface Thread { name: string; base: number; accent: number }

/** Cores de linha: base do tecido e cor do detalhe do ponto. */
export const THREADS: readonly Thread[] = [
  { name: 'Vermelho', base: 0xd8433b, accent: 0xffe3b8 },
  { name: 'Mostarda', base: 0xe5a32a, accent: 0x7a3b16 },
  { name: 'Verde-água', base: 0x2f9c8f, accent: 0xf7eccf },
  { name: 'Azul-anil', base: 0x3b62b5, accent: 0xf4c95d },
  { name: 'Rosa', base: 0xe77a9b, accent: 0xfff1ea },
  { name: 'Roxo', base: 0x7d55a8, accent: 0xf6c7e0 },
  { name: 'Verde-folha', base: 0x5d9440, accent: 0xf5efb4 },
  { name: 'Laranja', base: 0xe8743a, accent: 0xfff0cf },
  { name: 'Azul-céu', base: 0x5fb1dc, accent: 0xffffff },
  { name: 'Vinho', base: 0x8f2f4c, accent: 0xf0b9a5 },
  { name: 'Marinho', base: 0x2c3b63, accent: 0xe9a24b },
  { name: 'Lilás', base: 0xb294dd, accent: 0x4b2f75 },
  { name: 'Limão', base: 0xb5c23a, accent: 0x44571b },
  { name: 'Tijolo', base: 0xa9583a, accent: 0xf8d8a8 },
  { name: 'Turquesa', base: 0x25b5b9, accent: 0x0f4a59 },
  { name: 'Magenta', base: 0xc63d8e, accent: 0xffd8ea },
];
