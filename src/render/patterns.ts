/**
 * Texturas dos pontos, desenhadas em código. Cada ladrilho repete a cada 256 unidades do mundo e
 * guarda dois mapas: luz e sombra (canal R, 128 = neutro) e máscara da cor de detalhe (canal G).
 * O shader do território aplica por cima as cores de cada competidor.
 */
export const TILE = 256;
export const TILE_PX = 384;
export const TILE_PAD = 4;
export const ATLAS_COLS = 4;
export const ATLAS_ROWS = 3;

type Ctx = CanvasRenderingContext2D;
type Painter = (shade: Ctx, accent: Ctx) => void;

const gray = (v: number, a = 1) => `rgba(${v},${v},${v},${a})`;

function noise(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

/** Desenha com repetição nas bordas, para o ladrilho emendar sem costura aparente. */
function wrapped(ctx: Ctx, x: number, y: number, reach: number, draw: () => void): void {
  for (const ox of [-TILE, 0, TILE]) {
    if (x + ox < -reach || x + ox > TILE + reach) continue;
    for (const oy of [-TILE, 0, TILE]) {
      if (y + oy < -reach || y + oy > TILE + reach) continue;
      ctx.save();
      ctx.translate(x + ox, y + oy);
      draw();
      ctx.restore();
    }
  }
}

/** Um ponto de linha: sombra, corpo e brilho. */
function thread(ctx: Ctx, x1: number, y1: number, x2: number, y2: number, w: number, tone = 150): void {
  ctx.lineCap = 'round';
  const seg = (dx: number, dy: number, lw: number, style: string) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(x1 + dx, y1 + dy);
    ctx.lineTo(x2 + dx, y2 + dy);
    ctx.stroke();
  };
  seg(0.8, 1.6, w + 1.4, gray(40, 0.55));
  seg(0, 0, w, gray(tone));
  seg(-w * 0.14, -w * 0.2, w * 0.35, gray(Math.min(255, tone + 55), 0.75));
}

function maskLine(ctx: Ctx, x1: number, y1: number, x2: number, y2: number, w: number): void {
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function weave(ctx: Ctx, step: number, strength: number, seed: number): void {
  const rnd = noise(seed);
  for (let i = 0; i < TILE; i += step) {
    ctx.fillStyle = gray(rnd() > 0.5 ? 255 : 0, strength * (0.4 + rnd() * 0.6));
    ctx.fillRect(i, 0, step * 0.55, TILE);
    ctx.fillStyle = gray(rnd() > 0.5 ? 255 : 0, strength * (0.4 + rnd() * 0.6));
    ctx.fillRect(0, i, TILE, step * 0.55);
  }
}

const linen: Painter = (s) => {
  weave(s, 4, 0.1, 11);
  weave(s, 2, 0.05, 5);
};

const crochet: Painter = (s, a) => {
  s.fillStyle = gray(82);
  s.fillRect(0, 0, TILE, TILE);
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 4; col++) {
      const x = col * 64 + (row % 2 ? 32 : 0);
      const y = row * 32 + 30;
      wrapped(s, x, y, 44, () => {
        for (let k = -3; k <= 3; k++) {
          const ang = (k / 3) * 1.25;
          const ex = Math.sin(ang) * 29;
          const ey = -Math.cos(ang) * 29;
          thread(s, ex * 0.25, ey * 0.25, ex, ey, 8.5, 140 + (k % 2 ? 8 : 0));
        }
        s.fillStyle = gray(60);
        s.beginPath();
        s.arc(0, 1, 4, 0, 7);
        s.fill();
      });
      if (row % 4 === 1) {
        wrapped(a, x, y, 44, () => {
          for (let k = -3; k <= 3; k++) {
            const ang = (k / 3) * 1.25;
            maskLine(a, Math.sin(ang) * 7, -Math.cos(ang) * 7, Math.sin(ang) * 29, -Math.cos(ang) * 29, 9);
          }
        });
      } else if (row % 4 === 2) {
        // A fileira da frente cobre a de trás: apaga o detalhe onde ela passa.
        wrapped(a, x, y, 44, () => {
          a.fillStyle = '#000';
          a.beginPath();
          a.arc(0, 0, 32, Math.PI, 0);
          a.fill();
        });
      }
    }
  }
};

const knit: Painter = (s, a) => {
  s.fillStyle = gray(62);
  s.fillRect(0, 0, TILE, TILE);
  // Faixa de jacquard norueguês: losangos e pontinhos.
  const motif = (c: number, r: number) => {
    const rr = r % 16;
    if (rr === 1 || rr === 13) return c % 4 === 0;
    if (rr >= 3 && rr <= 11) {
      const d = Math.abs((c % 8) - 4) + Math.abs(rr - 7);
      return d === 4 || d <= 1;
    }
    return false;
  };
  for (let r = 0; r < 16; r++) {
    for (let c = 0; c < 16; c++) {
      const x = c * 16 + 8;
      const y = r * 16 + 8;
      wrapped(s, x, y, 18, () => {
        thread(s, -5, -7, -1.6, 7, 6.6, 146);
        thread(s, 5, -7, 1.6, 7, 6.6, 136);
      });
      if (motif(c, r)) {
        wrapped(a, x, y, 18, () => {
          maskLine(a, -5, -7, -1.6, 7, 7);
          maskLine(a, 5, -7, 1.6, 7, 7);
        });
      }
    }
  }
};

const CROSS_MOTIF = [
  '................',
  '...##......##...',
  '..####....####..',
  '.######..######.',
  '.##############.',
  '.##############.',
  '..############..',
  '...##########...',
  '....########....',
  '.....######.....',
  '......####......',
  '.......##.......',
  '................',
  '#..#..#..#..#..#',
  '.##.##.##.##.##.',
  '................',
];

const crossStitch: Painter = (s, a) => {
  s.fillStyle = gray(104);
  s.fillRect(0, 0, TILE, TILE);
  for (let r = 0; r < 16; r++) {
    for (let c = 0; c < 16; c++) {
      const x = c * 16;
      const y = r * 16;
      thread(s, x + 3.5, y + 12.5, x + 12.5, y + 3.5, 4.6, 128);
      thread(s, x + 3.5, y + 3.5, x + 12.5, y + 12.5, 4.6, 156);
      s.fillStyle = gray(40, 0.7);
      s.beginPath();
      s.arc(x, y, 1.7, 0, 7);
      s.fill();
      if (CROSS_MOTIF[r][c] === '#') {
        maskLine(a, x + 3.5, y + 12.5, x + 12.5, y + 3.5, 6);
        maskLine(a, x + 3.5, y + 3.5, x + 12.5, y + 12.5, 6);
      }
    }
  }
};

const loom: Painter = (s, a) => {
  const n = 16;
  const u = TILE / n;
  const isStripe = (i: number) => i % 8 === 2 || i % 8 === 3 || i % 8 === 6;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const over = (r + c) % 2 === 0;
      const x = c * u;
      const y = r * u;
      const g = over ? s.createLinearGradient(x, 0, x + u, 0) : s.createLinearGradient(0, y, 0, y + u);
      g.addColorStop(0, gray(66));
      g.addColorStop(0.45, gray(over ? 168 : 150));
      g.addColorStop(1, gray(70));
      s.fillStyle = g;
      s.fillRect(x, y, u, u);
      s.fillStyle = gray(30, 0.22);
      for (let k = 2; k < u; k += 4) {
        if (over) s.fillRect(x, y + k, u, 1);
        else s.fillRect(x + k, y, 1, u);
      }
      if (over ? isStripe(r) : isStripe(c) && c % 8 === 6) {
        a.fillStyle = '#fff';
        a.fillRect(x, y, u, u);
      }
    }
  }
};

const quilted: Painter = (s, a) => {
  // Losangos fofos de 64 unidades, com luz no meio e sombra na costura.
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 4; c++) {
      const x = c * 64 + (r % 2 ? 32 : 0);
      const y = r * 32;
      wrapped(s, x, y, 40, () => {
        const g = s.createRadialGradient(-6, -8, 2, 0, 0, 33);
        g.addColorStop(0, gray(178));
        g.addColorStop(0.55, gray(138));
        g.addColorStop(1, gray(66));
        s.fillStyle = g;
        s.beginPath();
        s.moveTo(0, -32);
        s.lineTo(32, 0);
        s.lineTo(0, 32);
        s.lineTo(-32, 0);
        s.fill();
      });
    }
  }
  weave(s, 4, 0.05, 3);
  for (let i = -4; i < 8; i++) {
    for (let k = 0; k < 32; k++) {
      const t = k * 8 + 1.4;
      for (const dir of [1, -1]) {
        const x0 = i * 64 + 32;
        const x = dir === 1 ? x0 + t : x0 - t + TILE;
        const y = t;
        thread(s, x, y, x + 4.6 * dir, y + 4.6, 2.6, 170);
        maskLine(a, x, y, x + 4.6 * dir, y + 4.6, 3);
      }
    }
  }
};

const zigzag: Painter = (s, a) => {
  weave(s, 4, 0.09, 21);
  for (let row = 0; row < 8; row++) {
    const y = row * 32 + 16;
    s.fillStyle = gray(60, 0.25);
    s.fillRect(0, y - 11, TILE, 22);
    for (let c = 0; c < 32; c++) {
      const x = c * 8;
      const up = c % 2 === 0;
      const y1 = y + (up ? 9 : -9);
      const y2 = y + (up ? -9 : 9);
      thread(s, x, y1, x + 8, y2, 3.6, 158);
      if (row % 2 === 0) maskLine(a, x, y1, x + 8, y2, 4.2);
    }
  }
};

const overlock: Painter = (s, a) => {
  weave(s, 3, 0.09, 8);
  for (let band = 0; band < 4; band++) {
    const x = band * 64;
    s.fillStyle = gray(50, 0.35);
    s.fillRect(x + 8, 0, 46, TILE);
    for (let i = -1; i < 22; i++) {
      const y = (i * TILE) / 21.3333;
      thread(s, x + 12, y + 9, x + 48, y, 3.4, 150);
      thread(s, x + 12, y + 9, x + 26, y + 13, 3, 132);
    }
    for (let i = 0; i < 16; i++) {
      const y = i * 16;
      for (const lane of [12, 49]) {
        thread(s, x + lane - 3.5, y + 1, x + lane, y + 11, 3.6, 170);
        thread(s, x + lane + 3.5, y + 1, x + lane, y + 11, 3.6, 160);
        maskLine(a, x + lane - 3.5, y + 1, x + lane, y + 11, 4.4);
        maskLine(a, x + lane + 3.5, y + 1, x + lane, y + 11, 4.4);
      }
    }
  }
};

/** Pétala ou folha em ponto cheio: fios paralelos presos ao contorno. */
function satin(s: Ctx, a: Ctx | null, len: number, wid: number): void {
  const shape = (ctx: Ctx, grow: number) => {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(wid + grow, -len * 0.25, wid + grow, -len * 0.85, 0, -len - grow);
    ctx.bezierCurveTo(-wid - grow, -len * 0.85, -wid - grow, -len * 0.25, 0, 0);
  };
  s.save();
  shape(s, 2);
  s.fillStyle = gray(44, 0.6);
  s.fill();
  shape(s, 0);
  s.clip();
  for (let y = 4; y > -len - 14; y -= 2.6) {
    const t = Math.abs(Math.sin(y * 2.1)) * 26;
    s.strokeStyle = gray(150 + t);
    s.lineWidth = 1.8;
    s.beginPath();
    s.moveTo(-wid, y + 8);
    s.lineTo(0, y);
    s.lineTo(wid, y + 8);
    s.stroke();
    s.strokeStyle = gray(84, 0.8);
    s.lineWidth = 0.8;
    s.beginPath();
    s.moveTo(-wid, y + 9.3);
    s.lineTo(0, y + 1.3);
    s.lineTo(wid, y + 9.3);
    s.stroke();
  }
  s.restore();
  if (a) {
    shape(a, 0);
    a.fillStyle = '#fff';
    a.fill();
  }
}

const embroidery: Painter = (s, a) => {
  for (let r = 0; r < 64; r++) {
    for (let c = -1; c < 9; c++) {
      const x = c * 32 + ((r * 11) % 32);
      s.strokeStyle = gray(r % 2 ? 146 : 120);
      s.lineWidth = 3;
      s.lineCap = 'butt';
      s.beginPath();
      s.moveTo(x + 1.5, r * 4 + 2);
      s.lineTo(x + 31, r * 4 + 2);
      s.stroke();
    }
  }
  const flowers: [number, number, number][] = [[64, 66, 1], [192, 194, 1], [196, 60, 0.62], [60, 196, 0.62]];
  for (const [x, y, k] of flowers) {
    const both = (rot: number, len: number, wid: number, accent: boolean, off = 0) => {
      const put = (ctx: Ctx, draw: () => void) =>
        wrapped(ctx, x, y, 80, () => {
          ctx.rotate(rot);
          ctx.translate(0, -off);
          ctx.scale(k, k);
          draw();
        });
      put(s, () => satin(s, null, len, wid));
      if (accent) {
        put(a, () => {
          a.beginPath();
          a.moveTo(0, 0);
          a.bezierCurveTo(wid, -len * 0.25, wid, -len * 0.85, 0, -len);
          a.bezierCurveTo(-wid, -len * 0.85, -wid, -len * 0.25, 0, 0);
          a.fillStyle = '#fff';
          a.fill();
        });
      }
    };
    for (let i = 0; i < 3; i++) both(i * 2.094 + 0.55, 34, 13, false, 36 * k);
    for (let i = 0; i < 6; i++) both((i * Math.PI) / 3, 44, 19, true);
    wrapped(s, x, y, 80, () => {
      s.fillStyle = gray(70);
      s.beginPath();
      s.arc(0, 1, 10 * k, 0, 7);
      s.fill();
      for (let i = 0; i < 7; i++) {
        const d = i ? 5.4 * k : 0;
        s.fillStyle = gray(190);
        s.beginPath();
        s.arc(Math.cos(i * 1.047) * d, Math.sin(i * 1.047) * d, 2.7 * k, 0, 7);
        s.fill();
      }
    });
    wrapped(a, x, y, 80, () => {
      a.fillStyle = '#000';
      a.beginPath();
      a.arc(0, 0, 10 * k, 0, 7);
      a.fill();
    });
  }
};

const denim: Painter = (s, a) => {
  const rnd = noise(77);
  s.fillStyle = gray(112);
  s.fillRect(0, 0, TILE, TILE);
  s.lineCap = 'butt';
  for (let i = -TILE; i < TILE; i += 4) {
    s.strokeStyle = gray(164, 0.75);
    s.lineWidth = 1.7;
    s.beginPath();
    s.moveTo(i, 0);
    s.lineTo(i + TILE, TILE);
    s.stroke();
  }
  for (let i = 0; i < 700; i++) {
    s.fillStyle = gray(rnd() > 0.5 ? 220 : 30, 0.12);
    s.fillRect(rnd() * 250, rnd() * 246, 1.5, 3 + rnd() * 7);
  }
  // Costura rebatida com pesponto duplo a cada 128 unidades.
  for (const y of [32, 160]) {
    const g = s.createLinearGradient(0, y - 5, 0, y + 30);
    g.addColorStop(0, gray(20, 0.6));
    g.addColorStop(0.2, gray(255, 0.16));
    g.addColorStop(0.8, gray(255, 0.05));
    g.addColorStop(1, gray(0, 0.4));
    s.fillStyle = g;
    s.fillRect(0, y - 5, TILE, 35);
    for (const o of [5, 19]) {
      for (let x = 0; x < TILE; x += 16) {
        thread(s, x + 3, y + o, x + 13, y + o, 3.6, 168);
        maskLine(a, x + 3, y + o, x + 13, y + o, 4.4);
      }
    }
  }
};

const damask: Painter = (s, a) => {
  for (let y = 0; y < TILE; y += 2) {
    s.fillStyle = gray(y % 4 ? 122 : 140);
    s.fillRect(0, y, TILE, 2);
  }
  const petal = (ctx: Ctx, rot: number, off: number, len: number, wid: number) => {
    ctx.save();
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.moveTo(0, -off);
    ctx.bezierCurveTo(wid, -off - len * 0.2, wid * 0.9, -off - len * 0.8, 0, -off - len);
    ctx.bezierCurveTo(-wid * 0.9, -off - len * 0.8, -wid, -off - len * 0.2, 0, -off);
    ctx.fill();
    ctx.restore();
  };
  const motif = (ctx: Ctx) => {
    petal(ctx, 0, 6, 46, 20);
    petal(ctx, Math.PI, 6, 40, 16);
    for (const side of [1, -1]) {
      petal(ctx, side * 0.85, 8, 36, 13);
      petal(ctx, side * 1.6, 8, 32, 11);
      petal(ctx, side * 2.35, 8, 30, 10);
      ctx.beginPath();
      ctx.arc(side * 40, -34, 8, 0, 7);
      ctx.arc(side * 33, 36, 5, 0, 7);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(0, -64, 5, 0, 7);
    ctx.arc(0, 57, 4, 0, 7);
    ctx.fill();
  };
  for (const [x, y] of [[64, 70], [192, 198]]) {
    wrapped(s, x, y, 80, () => {
      s.translate(1.5, 2.5);
      s.fillStyle = gray(48, 0.7);
      motif(s);
      s.translate(-1.5, -2.5);
      s.fillStyle = gray(166);
      motif(s);
    });
    wrapped(a, x, y, 80, () => {
      a.fillStyle = '#fff';
      motif(a);
    });
  }
  // Treliça de pontinhos entre os motivos.
  for (let i = 0; i < 32; i++) {
    for (const dir of [1, -1]) {
      const x = (128 + dir * i * 8 + TILE * 2) % TILE;
      const y = i * 8 + 4;
      s.fillStyle = gray(176);
      s.fillRect(x - 1.6, y - 1.6, 3.2, 3.2);
      a.fillStyle = '#fff';
      a.fillRect(x - 1.6, y - 1.6, 3.2, 3.2);
    }
  }
  s.fillStyle = gray(20, 0.1);
  for (let x = 0; x < TILE; x += 2) s.fillRect(x, 0, 0.8, TILE);
};

const PAINTERS: Painter[] = [
  linen, crochet, knit, crossStitch, loom, quilted, zigzag, overlock, embroidery, denim, damask,
];

function newCanvas(size: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d', { willReadFrequently: true })!];
}

const tiles = new Map<number, ImageData>();

/** Ladrilho pronto: R = luz, G = máscara de detalhe. */
function tile(index: number): ImageData {
  const cached = tiles.get(index);
  if (cached) return cached;
  const size = TILE_PX - TILE_PAD * 2;
  const [, s] = newCanvas(size);
  const [, a] = newCanvas(size);
  for (const [ctx, fill] of [[s, gray(128)], [a, '#000']] as const) {
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, size, size);
    ctx.scale(size / TILE, size / TILE);
  }
  PAINTERS[index](s, a);
  const out = s.getImageData(0, 0, size, size);
  const mask = a.getImageData(0, 0, size, size).data;
  for (let i = 0; i < mask.length; i += 4) {
    out.data[i + 1] = mask[i];
    out.data[i + 2] = 0;
    out.data[i + 3] = 255;
  }
  tiles.set(index, out);
  return out;
}

export function buildAtlas(): HTMLCanvasElement {
  const atlas = document.createElement('canvas');
  atlas.width = TILE_PX * ATLAS_COLS;
  atlas.height = TILE_PX * ATLAS_ROWS;
  const ctx = atlas.getContext('2d')!;
  const size = TILE_PX - TILE_PAD * 2;
  const [one, oneCtx] = newCanvas(size);
  PAINTERS.forEach((_, i) => {
    oneCtx.putImageData(tile(i), 0, 0);
    const x = (i % ATLAS_COLS) * TILE_PX;
    const y = Math.floor(i / ATLAS_COLS) * TILE_PX;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, TILE_PX, TILE_PX);
    ctx.clip();
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) ctx.drawImage(one, x + TILE_PAD + ox, y + TILE_PAD + oy);
    }
    ctx.restore();
  });
  return atlas;
}

/** Amostra colorida do ponto, para o menu. */
export function drawSwatch(canvas: HTMLCanvasElement, pattern: number, base: number, accent: number): void {
  const src = tile(pattern);
  const ctx = canvas.getContext('2d')!;
  const out = ctx.createImageData(canvas.width, canvas.height);
  const channel = (c: number, k: number) => (c >> (16 - k * 8)) & 255;
  for (let y = 0; y < out.height; y++) {
    for (let x = 0; x < out.width; x++) {
      const i = ((y % src.height) * src.width + (x % src.width)) * 4;
      const o = (y * out.width + x) * 4;
      const m = src.data[i + 1] / 255;
      const light = 0.42 + (src.data[i] / 255) * 1.16;
      for (let k = 0; k < 3; k++) {
        out.data[o + k] = Math.min(255, (channel(base, k) * (1 - m) + channel(accent, k) * m) * light);
      }
      out.data[o + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
}
