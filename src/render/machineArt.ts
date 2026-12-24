import type { MachineId } from '../sim/machines';

/** Lado do desenho, em pixels. */
export const ART = 256;

/** Onde a linha sai, em pixels do desenho: é o ponto que anda pelo mapa. */
export const NEEDLE: Record<MachineId, [number, number]> = {
  croche: [26, 128], trico: [30, 128], pontocruz: [16, 128],
  tear: [128, 206], pedal: [58, 178], jacquard: [128, 214],
  domestica: [56, 188], bordadeira: [58, 186], overloque: [66, 184], industrial: [50, 186],
};

type Ctx = CanvasRenderingContext2D;
const INK = '#2a2233';
const STEEL = '#d9dee6';
const STEEL_DARK = '#9aa3b3';
const WOOD = '#c98d52';
const WOOD_DARK = '#8f5b30';
const GOLD = '#e8bd55';
const CREAM = '#fff4dd';

export function css(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}

function mix(color: number, other: number, k: number): string {
  let out = 0;
  for (const s of [16, 8, 0]) {
    out |= Math.round(((color >> s) & 255) * (1 - k) + ((other >> s) & 255) * k) << s;
  }
  return css(out);
}

class Pen {
  readonly main: string;
  readonly dark: string;
  readonly light: string;
  constructor(readonly c: Ctx, color: number) {
    this.main = css(color);
    this.dark = mix(color, 0x1c1430, 0.38);
    this.light = mix(color, 0xffffff, 0.42);
    c.lineJoin = 'round';
    c.lineCap = 'round';
  }
  private finish(fill: string, line: number): void {
    this.c.fillStyle = fill;
    this.c.fill();
    if (line) {
      this.c.strokeStyle = INK;
      this.c.lineWidth = line;
      this.c.stroke();
    }
  }
  box(x: number, y: number, w: number, h: number, r: number, fill: string, line = 5): void {
    this.c.beginPath();
    this.c.roundRect(x, y, w, h, r);
    this.finish(fill, line);
  }
  dot(x: number, y: number, r: number, fill: string, line = 5): void {
    this.c.beginPath();
    this.c.arc(x, y, r, 0, Math.PI * 2);
    this.finish(fill, line);
  }
  shape(d: string, fill: string, line = 5): void {
    const p = new Path2D(d);
    this.c.fillStyle = fill;
    this.c.fill(p);
    if (line) {
      this.c.strokeStyle = INK;
      this.c.lineWidth = line;
      this.c.stroke(p);
    }
  }
  line(d: string, color: string, w: number): void {
    this.c.strokeStyle = color;
    this.c.lineWidth = w;
    this.c.stroke(new Path2D(d));
  }
  /** Traço com contorno. */
  rod(d: string, color: string, w: number): void {
    this.line(d, INK, w + 8);
    this.line(d, color, w);
  }
  ball(x: number, y: number, r: number): void {
    this.dot(x, y, r, this.main);
    this.c.save();
    this.c.beginPath();
    this.c.arc(x, y, r - 2.5, 0, 7);
    this.c.clip();
    for (let i = -3; i <= 3; i++) {
      this.line(`M${x - r} ${y + i * 11 - 12} Q${x} ${y + i * 11 + 14} ${x + r} ${y + i * 11 - 12}`, i % 2 ? this.dark : this.light, 3);
    }
    this.line(`M${x - r * 0.5} ${y - r} Q${x + r * 0.7} ${y} ${x - r * 0.4} ${y + r}`, this.light, 4);
    this.line(`M${x - r * 0.1} ${y - r} Q${x + r} ${y} ${x} ${y + r}`, this.dark, 3);
    this.c.restore();
  }
  spool(x: number, y: number, w: number, h: number): void {
    this.box(x - w / 2, y, w, h, 3, this.main, 4);
    for (let i = 1; i < 4; i++) this.line(`M${x - w / 2 + 3} ${y + (h * i) / 4} h${w - 6}`, this.dark, 2);
    this.box(x - w / 2 - 4, y - 6, w + 8, 8, 3, WOOD, 4);
    this.box(x - w / 2 - 4, y + h - 2, w + 8, 8, 3, WOOD, 4);
  }
  needle(x: number, from: number, to: number): void {
    this.rod(`M${x} ${from} V${to - 8}`, STEEL, 4);
    this.line(`M${x} ${from} V${to}`, INK, 3);
  }
  foot(x: number, y: number): void {
    this.shape(`M${x - 16} ${y} q0 -8 10 -8 h14 q8 0 8 8 z`, STEEL_DARK, 4);
  }
}

const DRAW: Record<MachineId, (p: Pen) => void> = {
  croche(p) {
    p.rod('M44 128 H214', STEEL, 13);
    p.line('M52 124 H206', '#ffffff', 3);
    p.shape('M26 128 C24 112 44 108 54 119 L54 124 C46 122 42 126 46 131 L56 131 L56 137 C40 143 28 140 26 128 Z', STEEL, 5);
    p.box(112, 114, 62, 28, 11, p.main);
    p.line('M124 122 H162', p.light, 4);
    p.dot(216, 128, 10, GOLD);
    p.ball(150, 166, 38);
    p.line('M118 150 C80 178 60 150 40 134', INK, 8);
    p.line('M118 150 C80 178 60 150 40 134', p.main, 4);
  },
  trico(p) {
    p.rod('M34 126 L222 78', WOOD, 10);
    p.rod('M34 130 L222 178', WOOD, 10);
    p.line('M44 121 L212 78', '#f0c792', 2.5);
    p.dot(224, 77, 13, p.main);
    p.dot(224, 179, 13, p.main);
    // Pedaço de tricô preso nas agulhas.
    p.shape('M92 104 L166 88 Q178 128 166 170 L92 152 Q84 128 92 104 Z', p.main);
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        const x = 106 + c * 17;
        const y = 112 + r * 12 - c * 1;
        p.line(`M${x - 5} ${y - 4} L${x} ${y + 4} L${x + 5} ${y - 4}`, r % 2 ? p.light : p.dark, 3.5);
      }
    }
  },
  pontocruz(p) {
    p.shape('M12 128 L70 119 H196 Q222 119 222 128 Q222 137 196 137 H70 Z', STEEL);
    p.line('M34 126 L72 123 H168', '#ffffff', 3);
    p.shape('M182 128 q0 -4 6 -4 h16 q6 0 6 4 q0 4 -6 4 h-16 q-6 0 -6 -4 z', INK, 0);
    p.line('M196 128 C206 168 150 190 128 160 S160 104 176 84 S226 60 236 92', INK, 10);
    p.line('M196 128 C206 168 150 190 128 160 S160 104 176 84 S226 60 236 92', p.main, 5);
    p.shape('M96 88 C96 70 120 70 120 86 C120 70 144 70 144 88 C144 102 120 114 120 114 C120 114 96 102 96 88 Z', p.main);
    p.line('M104 86 q2 -6 8 -5', p.light, 4);
  },
  tear(p) {
    p.box(36, 48, 18, 160, 5, WOOD);
    p.box(202, 48, 18, 160, 5, WOOD);
    p.box(24, 40, 208, 20, 8, WOOD);
    p.line('M34 47 H222', '#ecbf8b', 4);
    p.box(56, 60, 144, 128, 2, CREAM, 4);
    for (let x = 64; x < 200; x += 9) p.line(`M${x} 62 V130`, '#cdb68f', 2.5);
    p.box(56, 128, 144, 60, 2, p.main, 4);
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 9; c++) if ((r + c) % 2) p.box(59 + c * 15.5, 132 + r * 11, 13, 8, 2, r % 3 === 1 ? CREAM : p.dark, 0);
    }
    p.box(48, 108, 160, 16, 6, WOOD_DARK);
    p.shape('M92 146 Q128 130 164 146 Q128 162 92 146 Z', WOOD);
    p.box(112, 141, 32, 10, 4, p.light, 3);
    p.box(24, 188, 208, 20, 8, WOOD);
    p.dot(40, 198, 8, GOLD, 4);
    p.dot(216, 198, 8, GOLD, 4);
  },
  pedal(p) {
    p.box(22, 178, 214, 18, 5, WOOD);
    p.line('M32 184 H226', '#ecbf8b', 3);
    p.line('M48 198 Q60 226 40 236 M206 198 Q194 226 214 236 M62 212 H192', INK, 8);
    p.dot(127, 220, 15, 'rgba(0,0,0,0)', 6);
    p.shape('M160 178 V120 Q160 104 144 104 H92 Q78 104 78 118 V138 H42 V88 Q42 62 70 62 H176 Q206 62 206 92 V178 Z', '#2b2733');
    p.line('M54 92 Q54 74 72 74 H172', '#6d6780', 5);
    p.line('M92 88 q10 -12 20 0 t20 0 t20 0', GOLD, 4);
    p.dot(184, 104, 7, GOLD, 0);
    p.line('M184 118 v34 M176 130 q8 8 16 0 M176 146 q8 8 16 0', GOLD, 4);
    p.line('M168 172 H200', GOLD, 3);
    p.dot(216, 98, 27, STEEL_DARK);
    p.dot(216, 98, 15, '#2b2733', 4);
    p.dot(216, 98, 5, GOLD, 0);
    p.spool(140, 34, 24, 26);
    p.line('M140 34 Q90 26 60 62', p.main, 3);
    p.box(48, 132, 22, 14, 3, STEEL);
    p.needle(58, 146, 178);
    p.foot(60, 177);
  },
  jacquard(p) {
    p.box(30, 96, 20, 122, 4, '#6b7389');
    p.box(206, 96, 20, 122, 4, '#6b7389');
    p.box(22, 24, 212, 58, 8, p.main);
    p.line('M34 34 H220', p.light, 5);
    // Cartões perfurados.
    p.box(76, 12, 104, 60, 4, CREAM);
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 8; c++) if ((r * 5 + c * 3) % 4) p.dot(86 + c * 12, 24 + r * 12, 3, INK, 0);
    }
    for (let x = 58; x < 204; x += 8) p.line(`M${x} 84 L${128 + (x - 128) * 0.92} 150`, x % 16 ? CREAM : p.light, 2.5);
    p.box(42, 104, 172, 13, 4, STEEL);
    p.box(50, 146, 156, 54, 3, p.main, 4);
    for (const x of [80, 128, 176]) {
      p.shape(`M${x} 150 q16 14 0 46 q-16 -32 0 -46 z`, CREAM, 0);
      p.dot(x - 24, 173, 4, CREAM, 0);
    }
    p.dot(200, 173, 4, CREAM, 0);
    p.box(22, 200, 212, 20, 6, '#4b5268');
    p.dot(38, 210, 5, GOLD, 0);
    p.dot(218, 210, 5, GOLD, 0);
  },
  domestica(p) {
    p.box(22, 188, 214, 30, 12, CREAM);
    p.shape('M156 190 V128 Q156 116 144 116 H94 Q82 116 82 128 V144 H36 V84 Q36 54 66 54 H202 Q230 54 230 82 V190 Z', CREAM);
    p.shape('M36 98 V84 Q36 54 66 54 H202 Q230 54 230 82 V98 Z', p.main);
    p.line('M50 78 Q52 66 68 66 H196', p.light, 5);
    p.dot(193, 126, 17, p.main);
    p.line('M193 126 V114', CREAM, 5);
    p.dot(193, 166, 9, STEEL, 4);
    p.line('M92 107 h8 M106 107 l6 -5 l6 10 l6 -10 l6 5', INK, 3);
    p.box(224, 104, 18, 40, 7, STEEL_DARK);
    p.spool(120, 24, 26, 28);
    p.line('M120 26 Q76 18 60 54', p.main, 3);
    p.box(46, 142, 22, 12, 3, STEEL);
    p.needle(56, 154, 188);
    p.foot(58, 187);
  },
  bordadeira(p) {
    p.box(18, 190, 222, 28, 10, '#eef1f6');
    p.shape('M150 192 V126 Q150 114 138 114 H92 Q82 114 82 124 V142 H36 V72 Q36 48 60 48 H214 Q234 48 234 68 V192 Z', '#eef1f6');
    p.shape('M36 66 Q36 48 60 48 H214 Q234 48 234 68 V74 H36 Z', p.main);
    p.box(162, 88, 60, 62, 7, '#24304c');
    p.shape('M192 138 q-24 -14 -18 -28 q8 -12 18 0 q10 -12 18 0 q6 14 -18 28 z', p.light, 0);
    p.box(166, 160, 14, 12, 4, p.main, 3);
    p.box(186, 160, 14, 12, 4, GOLD, 3);
    p.box(206, 160, 14, 12, 4, STEEL_DARK, 3);
    for (let i = 0; i < 4; i++) p.box(70 + i * 24, 26, 16, 22, 3, [p.main, GOLD, p.dark, CREAM][i], 4);
    p.box(48, 86, 36, 30, 5, STEEL);
    p.line('M56 92 v18 M66 92 v18 M76 92 v18', STEEL_DARK, 4);
    p.needle(58, 142, 186);
    // Bastidor.
    p.c.beginPath();
    p.c.ellipse(76, 190, 52, 12, 0, 0, 7);
    p.c.fillStyle = CREAM;
    p.c.fill();
    p.c.strokeStyle = INK;
    p.c.lineWidth = 13;
    p.c.stroke();
    p.c.strokeStyle = WOOD;
    p.c.lineWidth = 7;
    p.c.stroke();
  },
  overloque(p) {
    p.box(26, 184, 206, 32, 8, '#565e74');
    // Quatro cones de linha.
    p.line('M44 60 H220', INK, 7);
    for (let i = 0; i < 4; i++) {
      const x = 62 + i * 46;
      p.shape(`M${x - 6} 20 H${x + 6} L${x + 16} 62 H${x - 16} Z`, [p.main, CREAM, p.light, p.dark][i], 4);
      p.line(`M${x} 20 Q${x - 6} 6 ${74 + i * 8} 82`, INK, 2);
    }
    p.shape('M42 144 V94 Q42 76 60 76 H206 Q224 76 224 94 V186 H112 V150 Q112 144 106 144 Z', p.main);
    p.line('M56 100 Q56 88 68 88 H196', p.light, 5);
    for (let i = 0; i < 4; i++) p.dot(128 + i * 24, 110, 9, [STEEL, GOLD, STEEL, GOLD][i], 4);
    p.box(124, 134, 88, 40, 6, p.dark, 4);
    p.line('M134 154 q9 -14 18 0 t18 0 t18 0 t14 0', CREAM, 4);
    p.dot(228, 126, 17, STEEL_DARK);
    p.needle(60, 144, 184);
    p.needle(74, 144, 184);
    p.foot(68, 183);
  },
  industrial(p) {
    p.box(12, 188, 234, 18, 4, '#e7d9bd');
    p.line('M34 208 V234 M222 208 V234', INK, 9);
    p.shape('M170 190 V120 Q170 108 158 108 H86 Q74 108 74 120 V142 H30 V86 Q30 70 46 70 H222 Q236 70 236 84 V190 Z', '#8fa39d');
    p.shape('M30 98 V86 Q30 70 46 70 H222 Q236 70 236 84 V98 Z', p.main);
    p.line('M44 84 H210', p.light, 5);
    p.box(182, 112, 44, 28, 5, '#24304c', 4);
    p.line('M190 126 h8 M204 126 h14', '#7dffc0', 5);
    p.dot(192, 162, 8, '#e2483f', 4);
    p.dot(214, 162, 8, '#66c46b', 4);
    p.dot(238, 114, 14, STEEL_DARK);
    // Porta-linha alto, típico das industriais.
    p.line('M206 70 V22 H150', INK, 6);
    p.shape('M178 34 H190 L200 70 H168 Z', p.main, 4);
    p.line('M184 34 Q170 10 150 24 Q90 40 54 70', p.dark, 3);
    p.box(38, 140, 24, 14, 3, STEEL);
    p.needle(50, 154, 186);
    p.foot(52, 187);
  },
};

export function drawMachine(id: MachineId, color: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = ART;
  DRAW[id](new Pen(canvas.getContext('2d')!, color));
  return canvas;
}

export function drawPickup(kind: 'oleo' | 'dedal' | 'bobina'): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const p = new Pen(canvas.getContext('2d')!, kind === 'oleo' ? 0xe5a32a : kind === 'dedal' ? 0x5fb1dc : 0xd8433b);
  p.dot(64, 64, 54, CREAM, 5);
  p.c.setLineDash([9, 8]);
  p.c.beginPath();
  p.c.arc(64, 64, 45, 0, 7);
  p.c.strokeStyle = p.main;
  p.c.lineWidth = 4;
  p.c.stroke();
  p.c.setLineDash([]);
  if (kind === 'oleo') {
    p.shape('M42 92 V66 Q42 56 54 54 L60 40 H68 L74 54 Q86 56 86 66 V92 Z', p.main, 4);
    p.line('M64 40 L88 28', INK, 5);
    p.shape('M94 34 q7 10 0 14 q-7 -4 0 -14 z', GOLD, 3);
    p.line('M52 82 V68', p.light, 5);
  } else if (kind === 'dedal') {
    p.shape('M44 92 L50 48 Q64 26 78 48 L84 92 Z', STEEL, 4);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) p.dot(55 + c * 9 + (r % 2 ? 0 : 1), 50 + r * 9, 2.2, STEEL_DARK, 0);
    p.box(38, 84, 52, 12, 5, p.main, 4);
  } else {
    p.box(42, 44, 44, 42, 3, p.main, 4);
    for (let i = 0; i < 4; i++) p.line(`M46 ${52 + i * 9} H82`, i % 2 ? p.light : p.dark, 3);
    p.box(34, 34, 60, 12, 5, STEEL, 4);
    p.box(34, 84, 60, 12, 5, STEEL, 4);
  }
  return canvas;
}
