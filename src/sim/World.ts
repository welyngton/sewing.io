import { ARENA_R, CELL, CENTER, GRID, PICKUPS, PLAYERS, WORLD } from './config';
import { MACHINES, THREADS, type Machine } from './machines';
import { Brain, STYLE_NAMES, type StyleName } from './bots';

export type PickupKind = 'oleo' | 'dedal' | 'bobina';
export interface Pickup { kind: PickupKind; x: number; y: number; alive: boolean; respawnAt: number }

export type DeathCause = 'cut' | 'covered';

export type WorldEvent =
  | { type: 'spawn'; player: Player; x: number; y: number }
  /** `gain` são as células que mudaram de dono; `atX` e `atY`, a célula onde a área fechou. */
  | { type: 'capture'; player: Player; cells: number; gain: number[]; atX: number; atY: number }
  | { type: 'death'; player: Player; by: Player | null; cause: DeathCause; cells: number }
  | { type: 'shield'; player: Player }
  | { type: 'pickup'; player: Player; kind: PickupKind };

export class Player {
  name = '';
  machine: Machine = MACHINES[0];
  thread = 0;
  brain: Brain | null = null;
  /** Pessoa de verdade, e não adversário automático. */
  human = false;
  alive = false;
  x = 0;
  y = 0;
  dir = 0;
  want = 0;
  outside = false;
  /** Pontos da linha solta, em pares x, y, para desenho e para os bots. */
  trail: number[] = [];
  /** Continuação prevista da linha, que o servidor ainda não confirmou (só online). */
  ahead: number[] = [];
  /** Células ocupadas pela linha solta. */
  trailCells: number[] = [];
  cells = 0;
  bestCells = 0;
  kills = 0;
  bornAt = 0;
  respawnAt = 0;
  turboUntil = 0;
  wideUntil = 0;
  shield = false;
  /** Parado no próprio tecido até o jogador dar a primeira direção. */
  waiting = false;
  graceUntil = 0;
  /** Caixa que contém todo o território (pode ser maior que ele). */
  x0 = 0; y0 = 0; x1 = 0; y1 = 0;

  constructor(readonly id: number) {}

  speedAt(time: number): number {
    return this.machine.speed * (time < this.turboUntil ? 1.4 : 1);
  }

  yarnAt(time: number): number {
    return this.machine.yarn + (time < this.wideUntil ? 2 : 0);
  }
}

const TAU = Math.PI * 2;

export function angleDelta(from: number, to: number): number {
  let d = (to - from) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

export interface Motion { x: number; y: number; dir: number }

/** Vira em direção a `want` e avança, sem sair da arena. O navegador usa a mesma conta para prever o servidor. */
export function advance(m: Motion, want: number, turn: number, speed: number, dt: number): Motion {
  const max = turn * dt;
  const dir = m.dir + Math.max(-max, Math.min(max, angleDelta(m.dir, want)));
  let x = m.x + Math.cos(dir) * speed * dt;
  let y = m.y + Math.sin(dir) * speed * dt;
  const r = Math.hypot(x - CENTER, y - CENTER);
  const limit = ARENA_R - CELL;
  if (r > limit) {
    x = CENTER + ((x - CENTER) / r) * limit;
    y = CENTER + ((y - CENTER) / r) * limit;
  }
  return { x, y, dir };
}

const ARENA_CELLS_SQ = (ARENA_R / CELL) ** 2;

export function cellInArena(cx: number, cy: number): boolean {
  const dx = cx + 0.5 - GRID / 2;
  const dy = cy + 0.5 - GRID / 2;
  return dx * dx + dy * dy < ARENA_CELLS_SQ;
}

/** Quantidade de células que valem ponto. */
export const ARENA_CELLS = (() => {
  let n = 0;
  for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) if (cellInArena(x, y)) n++;
  return n;
})();

/** Regras do jogo, sem nada de desenho: território, linhas, cortes e capturas. */
export class World {
  time = 0;
  readonly owner = new Uint8Array(GRID * GRID);
  /** Dono anterior e instante da troca: servem à animação da costura. */
  readonly previous = new Uint8Array(GRID * GRID);
  readonly changedAt = new Float32Array(GRID * GRID).fill(-100);
  /** Linha solta: id de quem está costurando naquela célula. */
  readonly trail = new Uint8Array(GRID * GRID);
  readonly players: Player[] = [];
  readonly pickups: Pickup[] = [];
  events: WorldEvent[] = [];

  private readonly mark = new Uint8Array(GRID * GRID);
  private readonly stack = new Int32Array(GRID * GRID);

  constructor(readonly random: () => number = Math.random, playerCount = PLAYERS) {
    for (let id = 1; id <= playerCount; id++) this.players.push(new Player(id));
    const kinds: PickupKind[] = ['oleo', 'dedal', 'bobina'];
    for (let i = 0; i < PICKUPS; i++) {
      const p: Pickup = { kind: kinds[i % 3], x: 0, y: 0, alive: true, respawnAt: 0 };
      this.placePickup(p);
      this.pickups.push(p);
    }
  }

  byId(id: number): Player {
    return this.players[id - 1];
  }

  fillWithBots(skip?: Player): void {
    for (const p of this.players) if (p !== skip) this.spawnBot(p);
  }

  spawnBot(p: Player, avoidThread = -1): void {
    p.brain = new Brain(this.random, this.scarcestStyle(p));
    p.name = p.brain.name;
    p.machine = MACHINES[Math.floor(this.random() * MACHINES.length)];
    do p.thread = Math.floor(this.random() * THREADS.length); while (p.thread === avoidThread);
    this.spawn(p);
  }

  /** Temperamento com menos adversários no momento, para cada um manter um terço deles. */
  private scarcestStyle(skip: Player): StyleName {
    const count = (style: StyleName) => this.players.filter((p) => p !== skip && p.brain?.style === style).length;
    return STYLE_NAMES.reduce((a, b) => (count(b) < count(a) ? b : a));
  }

  /** Vaga para uma pessoa entrar: a do menor adversário automático. */
  weakestBot(): Player | null {
    let best: Player | null = null;
    for (const p of this.players) if (!p.human && (!best || p.cells < best.cells)) best = p;
    return best;
  }

  spawn(p: Player, at?: { x: number; y: number }): void {
    const spot = at ?? this.findSpot(p.machine.start);
    p.x = spot.x;
    p.y = spot.y;
    p.dir = p.want = this.random() * TAU;
    p.alive = true;
    p.outside = false;
    p.trail = [];
    p.ahead = [];
    p.trailCells = [];
    p.cells = p.bestCells = p.kills = 0;
    p.bornAt = this.time;
    p.turboUntil = p.wideUntil = p.graceUntil = 0;
    p.shield = p.waiting = false;
    this.events.push({ type: 'spawn', player: p, x: p.x, y: p.y });
    const cx = Math.floor(p.x / CELL);
    const cy = Math.floor(p.y / CELL);
    const r = p.machine.start;
    p.x0 = p.x1 = cx;
    p.y0 = p.y1 = cy;
    for (let y = cy - r; y <= cy + r; y++) {
      for (let x = cx - r; x <= cx + r; x++) {
        if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r + 1 && cellInArena(x, y)) this.claim(p, x, y, cx, cy);
      }
    }
    p.bestCells = p.cells;
    this.settleCovered(p);
  }

  /** Procura um canto livre do tecido, longe das outras máquinas. */
  private findSpot(radius: number): { x: number; y: number } {
    let best = { x: CENTER, y: CENTER };
    let bestScore = -Infinity;
    for (let i = 0; i < 90; i++) {
      const a = this.random() * TAU;
      const d = Math.sqrt(this.random()) * (ARENA_R - (radius + 4) * CELL);
      const x = CENTER + Math.cos(a) * d;
      const y = CENTER + Math.sin(a) * d;
      let used = 0;
      const cx = Math.floor(x / CELL);
      const cy = Math.floor(y / CELL);
      const reach = radius + 3;
      for (let oy = -reach; oy <= reach; oy += 2) {
        for (let ox = -reach; ox <= reach; ox += 2) {
          const c = (cy + oy) * GRID + cx + ox;
          if (this.owner[c] || this.trail[c]) used++;
        }
      }
      let near = Infinity;
      for (const o of this.players) if (o.alive) near = Math.min(near, Math.hypot(o.x - x, o.y - y));
      const score = Math.min(near, 700) - used * 60;
      if (score > bestScore) {
        bestScore = score;
        best = { x, y };
        if (score >= 700) break;
      }
    }
    return best;
  }

  step(dt: number): void {
    this.time += dt;
    for (const p of this.players) {
      if (!p.alive) continue;
      p.brain?.think(this, p);
      if (!p.waiting) this.move(p, dt);
    }
    for (const k of this.pickups) if (!k.alive && this.time >= k.respawnAt) this.placePickup(k);
  }

  private move(p: Player, dt: number): void {
    const { x: nx, y: ny, dir } = advance(p, p.want, p.machine.turn, p.speedAt(this.time), dt);
    p.dir = dir;
    this.walk(p, nx, ny);
    if (!p.alive) return;
    p.x = nx;
    p.y = ny;
    if (p.outside) {
      const n = p.trail.length;
      if (n < 2 || Math.hypot(p.trail[n - 2] - nx, p.trail[n - 1] - ny) > 9) p.trail.push(nx, ny);
    }
    for (const k of this.pickups) {
      if (k.alive && Math.abs(k.x - nx) < 40 && Math.abs(k.y - ny) < 40) this.take(p, k);
    }
  }

  /** Percorre todas as células cruzadas, sem pular diagonais, para nenhum corte passar batido. */
  private walk(p: Player, tx: number, ty: number): void {
    let cx = Math.floor(p.x / CELL);
    let cy = Math.floor(p.y / CELL);
    const ex = Math.floor(tx / CELL);
    const ey = Math.floor(ty / CELL);
    const dx = tx - p.x;
    const dy = ty - p.y;
    const sx = Math.sign(dx);
    const sy = Math.sign(dy);
    let mx = sx ? ((cx + (sx > 0 ? 1 : 0)) * CELL - p.x) / dx : Infinity;
    let my = sy ? ((cy + (sy > 0 ? 1 : 0)) * CELL - p.y) / dy : Infinity;
    this.enter(p, cx, cy);
    for (let guard = 0; guard < 64 && p.alive && (cx !== ex || cy !== ey); guard++) {
      if (mx < my) {
        cx += sx;
        mx += CELL / Math.abs(dx);
      } else {
        cy += sy;
        my += CELL / Math.abs(dy);
      }
      this.enter(p, cx, cy);
    }
  }

  private enter(p: Player, cx: number, cy: number): void {
    const c = cy * GRID + cx;
    const t = this.trail[c];
    if (t && t !== p.id) this.cut(this.byId(t), p);
    if (this.owner[c] === p.id) {
      if (p.outside) this.capture(p, cx, cy);
      return;
    }
    if (!p.outside) {
      p.outside = true;
      p.trail = [p.x, p.y];
    }
    if (!this.trail[c]) {
      this.trail[c] = p.id;
      p.trailCells.push(c);
    }
  }

  private cut(victim: Player, by: Player): void {
    if (this.time < victim.graceUntil) return;
    if (victim.shield) {
      victim.shield = false;
      victim.graceUntil = this.time + 1.5;
      this.events.push({ type: 'shield', player: victim });
      return;
    }
    by.kills++;
    this.kill(victim, by, 'cut');
  }

  kill(p: Player, by: Player | null, cause: DeathCause): void {
    const cells = p.cells;
    this.clearTrail(p);
    const cx = p.x / CELL;
    const cy = p.y / CELL;
    for (let y = p.y0; y <= p.y1; y++) {
      for (let x = p.x0; x <= p.x1; x++) {
        const c = y * GRID + x;
        if (this.owner[c] !== p.id) continue;
        this.previous[c] = p.id;
        this.owner[c] = 0;
        this.changedAt[c] = this.time + Math.min(0.9, Math.hypot(x - cx, y - cy) / 60);
      }
    }
    p.cells = 0;
    p.alive = false;
    p.respawnAt = this.time + 2.5 + this.random() * 3;
    this.events.push({ type: 'death', player: p, by, cause, cells });
  }

  private clearTrail(p: Player): void {
    for (const c of p.trailCells) if (this.trail[c] === p.id) this.trail[c] = 0;
    p.trailCells = [];
    p.trail = [];
    p.ahead = [];
    p.outside = false;
  }

  private claim(p: Player, x: number, y: number, fromX: number, fromY: number): boolean {
    const c = y * GRID + x;
    const old = this.owner[c];
    if (old === p.id) return false;
    if (old) this.byId(old).cells--;
    this.previous[c] = old;
    this.owner[c] = p.id;
    this.changedAt[c] = this.time + Math.min(0.8, Math.hypot(x - fromX, y - fromY) / 70);
    p.cells++;
    if (x < p.x0) p.x0 = x;
    if (x > p.x1) p.x1 = x;
    if (y < p.y0) p.y0 = y;
    if (y > p.y1) p.y1 = y;
    return true;
  }

  /** Quem ficou sem nenhuma célula sai do jogo. */
  private settleCovered(by: Player): void {
    for (const o of this.players) {
      if (o !== by && o.alive && o.cells <= 0) {
        by.kills++;
        this.kill(o, by, 'covered');
      }
    }
  }

  /**
   * Fecha a área: a linha (alargada pela grossura do fio) vira tecido, junto com
   * toda região que ela separou do resto do mapa.
   */
  private capture(p: Player, atX: number, atY: number): void {
    const { mark, stack, owner } = this;
    const r = p.yarnAt(this.time);
    let x0 = p.x0, y0 = p.y0, x1 = p.x1, y1 = p.y1;
    for (const c of p.trailCells) {
      const x = c % GRID;
      const y = (c / GRID) | 0;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    x0 = Math.max(0, x0 - r - 1);
    y0 = Math.max(0, y0 - r - 1);
    x1 = Math.min(GRID - 1, x1 + r + 1);
    y1 = Math.min(GRID - 1, y1 + r + 1);

    for (let y = y0; y <= y1; y++) {
      for (let c = y * GRID + x0, end = y * GRID + x1; c <= end; c++) mark[c] = owner[c] === p.id ? 1 : 0;
    }
    const gain: number[] = [];
    for (const c of p.trailCells) {
      const x = c % GRID;
      const y = (c / GRID) | 0;
      for (let oy = -r; oy <= r; oy++) {
        for (let ox = -r; ox <= r; ox++) {
          if (ox * ox + oy * oy > r * r + 0.5) continue;
          const n = (y + oy) * GRID + x + ox;
          if (!mark[n] && cellInArena(x + ox, y + oy)) {
            mark[n] = 1;
            gain.push(n);
          }
        }
      }
    }

    // Inunda a partir de `seed`; se `out` existir, guarda as células alcançadas.
    const flood = (seed: number, out?: number[]) => {
      let top = 0;
      stack[top++] = seed;
      mark[seed] = 2;
      while (top) {
        const c = stack[--top];
        out?.push(c);
        const x = c % GRID;
        const y = (c / GRID) | 0;
        if (x > x0 && !mark[c - 1]) { mark[c - 1] = 2; stack[top++] = c - 1; }
        if (x < x1 && !mark[c + 1]) { mark[c + 1] = 2; stack[top++] = c + 1; }
        if (y > y0 && !mark[c - GRID]) { mark[c - GRID] = 2; stack[top++] = c - GRID; }
        if (y < y1 && !mark[c + GRID]) { mark[c + GRID] = 2; stack[top++] = c + GRID; }
      }
    };
    for (let x = x0; x <= x1; x++) {
      if (!mark[y0 * GRID + x]) flood(y0 * GRID + x);
      if (!mark[y1 * GRID + x]) flood(y1 * GRID + x);
    }
    for (let y = y0; y <= y1; y++) {
      if (!mark[y * GRID + x0]) flood(y * GRID + x0);
      if (!mark[y * GRID + x1]) flood(y * GRID + x1);
    }
    // Só entram as regiões encostadas na linha nova; buracos antigos continuam de quem são.
    for (let i = 0, n = gain.length; i < n; i++) {
      const c = gain[i];
      for (let oy = -GRID; oy <= GRID; oy += GRID) {
        for (let ox = -1; ox <= 1; ox++) if (!mark[c + oy + ox]) flood(c + oy + ox, gain);
      }
    }

    this.sew(p, gain, atX, atY);
  }

  /** Entrega as células a quem fechou a área e recolhe a linha solta. */
  sew(p: Player, cells: number[], atX: number, atY: number): void {
    this.clearTrail(p);
    const gain = cells.filter((c) => this.claim(p, c % GRID, (c / GRID) | 0, atX, atY));
    p.bestCells = Math.max(p.bestCells, p.cells);
    this.events.push({ type: 'capture', player: p, cells: gain.length, gain, atX, atY });
    this.settleCovered(p);
  }

  private take(p: Player, k: Pickup): void {
    if (k.kind === 'oleo') p.turboUntil = this.time + 6;
    else if (k.kind === 'bobina') p.wideUntil = this.time + 15;
    else p.shield = true;
    k.alive = false;
    k.respawnAt = this.time + 12 + this.random() * 15;
    this.events.push({ type: 'pickup', player: p, kind: k.kind });
  }

  private placePickup(k: Pickup): void {
    const a = this.random() * TAU;
    const d = Math.sqrt(this.random()) * (ARENA_R - CELL * 6);
    k.x = CENTER + Math.cos(a) * d;
    k.y = CENTER + Math.sin(a) * d;
    k.alive = true;
  }

  isOwn(p: Player, x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= WORLD || y >= WORLD) return false;
    return this.owner[Math.floor(y / CELL) * GRID + Math.floor(x / CELL)] === p.id;
  }

  ranking(): Player[] {
    return this.players.filter((p) => p.alive).sort((a, b) => b.cells - a.cells);
  }
}
