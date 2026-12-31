import { ARENA_R, CELL, CENTER, GRID } from './config';
import type { Player, World } from './World';

const FIRST = ['Dona', 'Vovó', 'Tia', 'Seu', 'Mestre', 'Madame', 'Comadre', 'Vovô'];
const LAST = [
  'Alfinete', 'Bobina', 'Carretel', 'Retalho', 'Dedal', 'Bainha', 'Tesourinha', 'Novelo', 'Botão',
  'Crochê', 'Fuxico', 'Chita', 'Cetim', 'Veludo', 'Linhares', 'Renda', 'Zíper', 'Algodão', 'Flanela',
  'Colchete', 'Franzido', 'Pesponto', 'Viés', 'Tricoline', 'Organza', 'Lã', 'Sianinha', 'Matelassê',
];

interface Point { x: number; y: number }

/** Faixas de onde sai o temperamento de cada adversário. */
interface Style {
  /** Segundos entre uma decisão e outra. */
  reaction: [number, number];
  /** Comprimento da saída, em células. */
  greed: [number, number];
  /** Largura do laço em relação ao comprimento. */
  width: [number, number];
  /** Quanto compara o perigo com o caminho de volta: 0 só percebe quem já está em cima da linha. */
  caution: [number, number];
  /** Segundos de folga que exige além disso. */
  margin: number;
  /** Alcance da caça a linhas alheias, em células; menos de 1 é não caçar. */
  hunt: [number, number];
}

export type StyleName = 'bobo' | 'mediano' | 'esperto';

/** Cada temperamento fica com um terço dos adversários. */
export const STYLES: Record<StyleName, Style> = {
  bobo: { reaction: [0.45, 0.8], greed: [26, 42], width: [0.3, 0.6], caution: [0, 0.1], margin: 0, hunt: [0, 0] },
  mediano: { reaction: [0.3, 0.5], greed: [12, 26], width: [0.6, 1.2], caution: [0.35, 0.7], margin: 0.15, hunt: [-3, 5] },
  esperto: { reaction: [0.18, 0.38], greed: [9, 24], width: [0.7, 1.5], caution: [0.7, 1.3], margin: 0.3, hunt: [-3, 9] },
};

export const STYLE_NAMES = Object.keys(STYLES) as StyleName[];

function clampToArena(p: Point): Point {
  const dx = p.x - CENTER;
  const dy = p.y - CENTER;
  const r = Math.hypot(dx, dy);
  const limit = ARENA_R - CELL * 2;
  return r > limit ? { x: CENTER + (dx / r) * limit, y: CENTER + (dy / r) * limit } : p;
}

/** Decide para onde um adversário costura: sai em laço, volta se ameaçado, corta quem vacila. */
export class Brain {
  readonly name: string;
  private readonly reaction: number;
  private readonly hunt: number;
  private readonly greed: number;
  private readonly caution: number;
  private nextThink = 0;
  private path: Point[] = [];
  private exit: Point | null = null;
  private wasOutside = false;
  private giveUpAt = 0;

  constructor(private readonly random: () => number, readonly style: StyleName) {
    const pick = (list: string[]) => list[Math.floor(random() * list.length)];
    this.name = `${pick(FIRST)} ${pick(LAST)}`;
    const { reaction, hunt, greed, caution } = STYLES[style];
    this.reaction = this.between(reaction);
    this.hunt = this.between(hunt);
    this.greed = this.between(greed);
    this.caution = this.between(caution);
  }

  private between([min, max]: [number, number]): number {
    return min + this.random() * (max - min);
  }

  think(world: World, me: Player): void {
    if (world.time < this.nextThink) return;
    this.nextThink = world.time + this.reaction * (0.8 + this.random() * 0.4);

    if (me.outside !== this.wasOutside) {
      if (me.outside) this.exit = { x: me.x, y: me.y };
      else this.path = [];
      this.wasOutside = me.outside;
    }

    const home = me.outside ? this.nearestHome(world, me) : null;
    const homeDist = home ? Math.hypot(home.x - me.x, home.y - me.y) : 0;

    if (home && this.threatened(world, me, homeDist)) {
      this.path = [];
      this.aim(me, home);
      return;
    }
    const prey = this.findPrey(world, me, homeDist);
    if (prey) {
      this.aim(me, prey);
      return;
    }
    if (!this.path.length || world.time > this.giveUpAt) {
      if (home) {
        this.aim(me, home);
        return;
      }
      this.plan(world, me);
    }
    const goal = this.path[0];
    if (Math.hypot(goal.x - me.x, goal.y - me.y) < CELL * 2.2) this.path.shift();
    this.aim(me, this.path[0] ?? home ?? goal);
  }

  private aim(me: Player, to: Point): void {
    me.want = Math.atan2(to.y - me.y, to.x - me.x);
  }

  /** Busca em anéis a célula própria mais próxima. */
  private nearestHome(world: World, me: Player): Point {
    const cx = Math.floor(me.x / CELL);
    const cy = Math.floor(me.y / CELL);
    const own = (x: number, y: number) => x >= 0 && y >= 0 && x < GRID && y < GRID && world.owner[y * GRID + x] === me.id;
    for (let r = 1; r < 50; r++) {
      let best: Point | null = null;
      let bestD = Infinity;
      for (let o = -r; o <= r; o++) {
        const ring = [[cx + o, cy - r], [cx + o, cy + r], [cx - r, cy + o], [cx + r, cy + o]];
        for (const [x, y] of ring) {
          const d = (x - cx) ** 2 + (y - cy) ** 2;
          if (d < bestD && own(x, y)) {
            bestD = d;
            best = { x: (x + 0.5) * CELL, y: (y + 0.5) * CELL };
          }
        }
      }
      if (best) return best;
    }
    if (this.exit && world.isOwn(me, this.exit.x, this.exit.y)) return this.exit;
    for (let y = me.y0; y <= me.y1; y++) {
      for (let x = me.x0; x <= me.x1; x++) if (own(x, y)) return { x: (x + 0.5) * CELL, y: (y + 0.5) * CELL };
    }
    return this.exit ?? { x: me.x, y: me.y };
  }

  private threatened(world: World, me: Player, homeDist: number): boolean {
    const timeHome = homeDist / me.speedAt(world.time);
    for (const o of world.players) {
      if (o === me || !o.alive) continue;
      if (Math.abs(o.x - me.x) > 1300 || Math.abs(o.y - me.y) > 1300) continue;
      let near = Infinity;
      for (let i = 0; i < me.trail.length; i += 8) {
        near = Math.min(near, Math.hypot(me.trail[i] - o.x, me.trail[i + 1] - o.y));
      }
      if (near / o.speedAt(world.time) < timeHome * this.caution + STYLES[this.style].margin) return true;
    }
    return false;
  }

  private findPrey(world: World, me: Player, homeDist: number): Point | null {
    if (this.hunt < 1 || homeDist > CELL * 14) return null;
    let best: Point | null = null;
    let bestD = CELL * this.hunt;
    for (const o of world.players) {
      if (o === me || !o.alive || !o.outside || world.time - o.bornAt < 10) continue;
      if (Math.abs(o.x - me.x) > 1400 || Math.abs(o.y - me.y) > 1400) continue;
      for (let i = 0; i < o.trail.length; i += 6) {
        const d = Math.hypot(o.trail[i] - me.x, o.trail[i + 1] - me.y);
        if (d < bestD) {
          bestD = d;
          best = { x: o.trail[i], y: o.trail[i + 1] };
        }
      }
    }
    return best;
  }

  /** Planeja um laço retangular a partir da borda mais conveniente do próprio tecido. */
  private plan(world: World, me: Player): void {
    let bestAngle = 0;
    let bestEdge = 0;
    let bestScore = -Infinity;
    const length = this.greed * (0.5 + this.random() * 0.7) * CELL;
    for (let i = 0; i < 7; i++) {
      const a = this.random() * Math.PI * 2;
      let edge = 0;
      while (edge < 4000 && world.isOwn(me, me.x + Math.cos(a) * edge, me.y + Math.sin(a) * edge)) edge += CELL;
      const fx = me.x + Math.cos(a) * (edge + length);
      const fy = me.y + Math.sin(a) * (edge + length);
      const over = Math.max(0, Math.hypot(fx - CENTER, fy - CENTER) - ARENA_R);
      const score = -edge - over * 3 - (world.isOwn(me, fx, fy) ? 600 : 0) + this.random() * 200;
      if (score > bestScore) {
        bestScore = score;
        bestAngle = a;
        bestEdge = edge;
      }
    }
    const side = this.random() < 0.5 ? 1 : -1;
    const width = length * this.between(STYLES[this.style].width) * side;
    const ux = Math.cos(bestAngle);
    const uy = Math.sin(bestAngle);
    const at = (along: number, across: number) =>
      clampToArena({ x: me.x + ux * along - uy * across, y: me.y + uy * along + ux * across });
    this.path = [at(bestEdge + length, 0), at(bestEdge + length, width), at(bestEdge * 0.5, width)];
    this.giveUpAt = world.time + (bestEdge + length * 4) / me.machine.speed + 2;
  }
}
