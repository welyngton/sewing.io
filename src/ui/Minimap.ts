import { css } from '../render/machineArt';
import { ARENA_R, CELL, CENTER, GRID, WORLD } from '../sim/config';
import { THREADS } from '../sim/machines';
import { cellInArena, type Player, type World } from '../sim/World';

export interface View { w: number; h: number }

/** Alcance do mapa em relação à tela: 1,6 dá mais ou menos o dobro da distância até a borda visível. */
const REACH = 1.6;
/** Faixa de névoa que aparece em volta da área revelada. */
const MARGIN = 1.16;
const INK = '#2a2233';
const CLOTH = 0xece0c8;
const FOG = 0x5b5470;

/** Raio revelado, em unidades do mundo. Depende só da área da tela: girar o aparelho não muda nada. */
export function revealRadius(view: View): number {
  return REACH * Math.sqrt(view.w * view.h);
}

/** Competidores que o mapa pode mostrar: vivos e dentro do raio. */
export function revealed(world: World, focus: Player, radius: number): Player[] {
  return world.players.filter((p) => p !== focus && p.alive && Math.hypot(p.x - focus.x, p.y - focus.y) <= radius);
}

/** Cor de uma célula no mapa, ou null fora da arena. Na névoa só o próprio tecido aparece. */
export function cellColor(world: World, me: Player, cx: number, cy: number, clear: boolean): number | null {
  if (cx < 0 || cy < 0 || cx >= GRID || cy >= GRID || !cellInArena(cx, cy)) return null;
  const id = world.owner[cy * GRID + cx];
  if (id === me.id || (id && clear)) return THREADS[world.byId(id).thread].base;
  return clear ? CLOTH : FOG;
}

function paint(data: Uint8ClampedArray, at: number, color: number | null): void {
  data[at] = (color ?? 0) >> 16;
  data[at + 1] = ((color ?? 0) >> 8) & 255;
  data[at + 2] = (color ?? 0) & 255;
  data[at + 3] = color === null ? 0 : 255;
}

function dot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, line: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 7);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = line;
  ctx.strokeStyle = INK;
  ctx.stroke();
}

/** Mapa dos arredores, coberto de névoa ao longe, e a miniatura do bastidor inteiro. */
export class Minimap {
  private readonly near: CanvasRenderingContext2D;
  private readonly whole: CanvasRenderingContext2D;
  private readonly wholeImage: ImageData;
  /** Um pixel por célula, ampliado depois. */
  private readonly cells = document.createElement('canvas').getContext('2d')!;

  constructor(near: HTMLCanvasElement, whole: HTMLCanvasElement) {
    this.near = near.getContext('2d')!;
    this.whole = whole.getContext('2d')!;
    this.wholeImage = this.whole.createImageData(whole.width, whole.height);
  }

  drawNear(world: World, focus: Player, view: View): void {
    const ctx = this.near;
    const size = ctx.canvas.width;
    const radius = revealRadius(view);
    const half = radius * MARGIN;
    const k = size / (half * 2);
    const left = focus.x - half;
    const top = focus.y - half;

    const x0 = Math.floor(left / CELL);
    const y0 = Math.floor(top / CELL);
    const n = Math.ceil((half * 2) / CELL) + 1;
    const image = this.cells.createImageData(n, n);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const far = Math.hypot((x0 + x + 0.5) * CELL - focus.x, (y0 + y + 0.5) * CELL - focus.y) > radius;
        paint(image.data, (y * n + x) * 4, cellColor(world, focus, x0 + x, y0 + y, !far));
      }
    }
    if (this.cells.canvas.width !== n) this.cells.canvas.width = this.cells.canvas.height = n;
    this.cells.putImageData(image, 0, 0);

    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(this.cells.canvas, (x0 * CELL - left) * k, (y0 * CELL - top) * k, n * CELL * k, n * CELL * k);

    const mid = size / 2;
    ctx.beginPath();
    ctx.arc(mid, mid, radius * k, 0, 7);
    ctx.lineWidth = size / 80;
    ctx.strokeStyle = '#fbf0dc';
    ctx.stroke();
    ctx.lineWidth = size / 130;
    ctx.strokeStyle = 'rgb(42 34 51 / 0.55)';
    ctx.strokeRect(mid - (view.w / 2) * k, mid - (view.h / 2) * k, view.w * k, view.h * k);

    for (const p of revealed(world, focus, radius)) {
      dot(ctx, (p.x - left) * k, (p.y - top) * k, size / 24, css(THREADS[p.thread].base), size / 64);
    }
    dot(ctx, mid, mid, size / 24, '#fff', size / 64);
  }

  drawWhole(world: World, focus: Player): void {
    const ctx = this.whole;
    const size = ctx.canvas.width;
    const step = GRID / size;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const color = cellColor(world, focus, Math.floor((x + 0.5) * step), Math.floor((y + 0.5) * step), false);
        paint(this.wholeImage.data, (y * size + x) * 4, color);
      }
    }
    ctx.putImageData(this.wholeImage, 0, 0);
    const k = size / WORLD;
    // Perto da borda o ponto recua um pouco, para não ficar cortado.
    const away = Math.hypot(focus.x - CENTER, focus.y - CENTER);
    const pull = Math.min(1, (ARENA_R * 0.86) / Math.max(1, away));
    dot(ctx, (CENTER + (focus.x - CENTER) * pull) * k, (CENTER + (focus.y - CENTER) * pull) * k, size / 11, '#fff', size / 26);
  }
}
