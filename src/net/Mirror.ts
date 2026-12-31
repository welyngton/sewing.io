import { GRID } from '../sim/config';
import { MACHINES, THREADS } from '../sim/machines';
import { advance, angleDelta, World, type Motion, type Player } from '../sim/World';
import { FLAG, type Look, type Own, type PickupState, type Round, type Spot, type Tick, type Welcome } from './protocol';

/** Passo máximo da previsão, igual ao do servidor. */
const STEP = 1 / 30;
/** Quanto a máquina pode andar sem notícia do servidor antes de parar. */
const MAX_LEAD = 0.6;
const SEQ = 65536;
/** O plano grátis conta as mensagens recebidas: no máximo 10 por segundo virando e 1 em linha reta. */
const SEND_GAP = 0.1;
const REPEAT = 1;

interface Steer { seq: number; at: number; want: number }

/**
 * Cópia da sala no navegador. Os adversários aparecem uma fração de segundo atrás, entre duas
 * posições conhecidas; a própria máquina é prevista à frente, para responder na hora ao comando.
 * Todos os tempos são em segundos.
 */
export class Mirror {
  readonly world: World;
  readonly me: Player;
  readonly round: Round;
  /** A própria máquina renasceu. */
  onSpawn: () => void = () => {};
  /** Ainda não mostrado: do mais antigo ao mais novo. */
  private readonly queue: Tick[] = [];
  private readonly base: Spot[] = [];
  private newest: Tick | null = null;
  private previous: Tick | null = null;
  /** Relógio do servidor menos o do navegador, pela mensagem que menos demorou. */
  private clock = -Infinity;
  private jitter = 0.03;
  private delay = 0.12;
  /** Última direção pedida pelo jogador. */
  wish: number | null = null;
  private steers: Steer[] = [];
  private seq = 0;
  private lastSent = -Infinity;
  private slipX = 0;
  private slipY = 0;
  private lastUpdate = 0;
  /** Instante do último estado mostrado. */
  private applied = 0;

  constructor(w: Welcome, public myThread: number) {
    const world = new World(Math.random, w.players.length);
    this.world = world;
    this.round = w.round;
    this.me = world.byId(w.you);
    world.time = w.time;
    world.owner.set(w.owner);
    w.players.forEach((from, i) => {
      const p = world.players[i];
      this.dress(p, from.look);
      p.kills = from.kills;
      p.bestCells = from.bestCells;
      p.trail = from.trail;
      p.x0 = p.y0 = GRID;
      const spot = w.spots[p.id];
      if (!spot) return;
      p.alive = true;
      p.x = spot.x;
      p.y = spot.y;
      this.place(p, spot);
      p.outside = (spot.flags & FLAG.outside) !== 0;
    });
    for (let c = 0; c < w.owner.length; c++) {
      if (!w.owner[c]) continue;
      const p = world.byId(w.owner[c]);
      const x = c % GRID;
      const y = (c / GRID) | 0;
      p.cells++;
      p.x0 = Math.min(p.x0, x);
      p.x1 = Math.max(p.x1, x);
      p.y0 = Math.min(p.y0, y);
      p.y1 = Math.max(p.y1, y);
    }
    this.setPickups(w.pickups);
  }

  private dress(p: Player, look: Look): void {
    p.name = look.name;
    p.human = look.human;
    p.machine = MACHINES[look.machine];
    p.thread = look.thread;
    // Na sua tela, só você usa a cor que escolheu.
    if (p === this.me) p.thread = this.myThread;
    else if (p.thread === this.myThread) p.thread = (p.thread + 1 + (p.id % (THREADS.length - 1))) % THREADS.length;
  }

  private setPickups(list: PickupState[]): void {
    for (const { index, ...state } of list) if (this.world.pickups[index]) Object.assign(this.world.pickups[index], state);
  }

  receive(tick: Tick, now: number): void {
    this.queue.push(tick);
    this.newest = tick;
    const clock = tick.time - now;
    // A folga mínima cede bem devagar, para acompanhar relógios que se afastam.
    this.clock = Math.max(this.clock - 0.0003, clock);
    this.jitter = Math.max(this.jitter * 0.985, this.clock - clock);
  }

  /** Registra a direção desejada; devolve o comando a enviar, ou null se nada mudou. */
  steer(want: number | null, now: number): { seq: number; want: number } | null {
    const { me } = this;
    if (!me.alive) return null;
    // Guardada até poder sair: um toque curto não se perde no intervalo entre envios.
    this.wish = want ?? this.wish;
    if (this.wish === null) return null;
    want = this.wish;
    const last = this.steers[this.steers.length - 1];
    const turned = !last || Math.abs(angleDelta(last.want, want)) > 0.03;
    if (now - this.lastSent < (turned ? SEND_GAP : REPEAT)) return null;
    this.seq = (this.seq + 1) % SEQ;
    this.steers.push({ seq: this.seq, at: now, want });
    this.lastSent = now;
    return { seq: this.seq, want };
  }

  /** Avança a cópia até o instante atual. */
  update(now: number): void {
    const { world, queue } = this;
    const dt = Math.min(0.1, Math.max(0, now - this.lastUpdate));
    this.lastUpdate = now;
    if (!this.newest) return;
    const wanted = Math.min(0.35, 0.085 + this.jitter);
    this.delay += (wanted - this.delay) * (1 - Math.exp(-dt * 1.5));
    const playback = Math.max(world.time, now + this.clock - this.delay);

    while (queue.length && queue[0].time <= playback) this.apply(queue.shift()!);
    // Sem novidades, o relógio espera: adiantar faria os adversários saltarem depois.
    world.time = Math.max(world.time, Math.min(playback, this.newest.time + 0.25));

    const next = queue[0];
    for (const p of world.players) {
      const a = this.base[p.id];
      if (!p.alive || p === this.me || !a) continue;
      const b = next?.spots[p.id];
      const span = next ? next.time - this.applied : 0;
      const k = b && span > 0 && Math.hypot(b.x - a.x, b.y - a.y) < 200 ? Math.max(0, Math.min(1, (world.time - this.applied) / span)) : 0;
      p.x = a.x + (b ? (b.x - a.x) * k : 0);
      p.y = a.y + (b ? (b.y - a.y) * k : 0);
      p.dir = a.dir + (b ? angleDelta(a.dir, b.dir) * k : 0);
    }
    this.predict(now, dt);
  }

  private apply(tick: Tick): void {
    const { world } = this;
    world.time = this.applied = tick.time;
    for (const e of tick.events) {
      const p = world.byId(e.id);
      if (e.type === 'spawn') {
        // Uma vaga pode trocar de dono sem que a morte anterior tenha sido vista.
        if (p.alive) world.kill(p, null, 'covered');
        this.dress(p, e.look);
        world.spawn(p, e);
        if (p !== this.me) continue;
        // A cor pode ter mudado no menu: os outros abrem mão dela de novo.
        for (const o of world.players) if (o !== p) this.dress(o, { name: o.name, human: o.human, machine: MACHINES.indexOf(o.machine), thread: o.thread });
        this.restart();
        this.onSpawn();
      } else if (e.type === 'death') {
        if (!p.alive) continue;
        const by = e.by ? world.byId(e.by) : null;
        if (by) by.kills++;
        world.kill(p, by, e.cause);
      } else if (e.type === 'capture') world.sew(p, e.cells, e.atX, e.atY);
      else world.events.push(e.type === 'pickup' ? { type: 'pickup', player: p, kind: e.kind } : { type: 'shield', player: p });
    }
    this.setPickups(tick.pickups);
    for (const p of world.players) {
      const spot = tick.spots[p.id];
      if (!p.alive || !spot) continue;
      const outside = (spot.flags & FLAG.outside) !== 0;
      if (outside) {
        const from = this.base[p.id] ?? spot;
        if (!p.outside) p.trail = [from.x, from.y];
        const n = p.trail.length;
        if (Math.hypot(p.trail[n - 2] - spot.x, p.trail[n - 1] - spot.y) > 9) p.trail.push(spot.x, spot.y);
      }
      p.outside = outside;
      this.place(p, spot);
    }
    if (this.me.alive) {
      this.me.turboUntil = tick.own.turbo ? tick.time + tick.own.turbo : 0;
      this.me.wideUntil = tick.own.wide ? tick.time + tick.own.wide : 0;
    }
  }

  private place(p: Player, spot: Spot): void {
    const { time } = this.world;
    const until = (flag: number) => (spot.flags & flag ? time + 0.5 : 0);
    this.base[p.id] = spot;
    p.dir = spot.dir;
    p.turboUntil = until(FLAG.turbo);
    p.wideUntil = until(FLAG.wide);
    p.graceUntil = until(FLAG.grace);
    p.shield = (spot.flags & FLAG.shield) !== 0;
    p.waiting = (spot.flags & FLAG.waiting) !== 0;
  }

  private restart(): void {
    this.steers = [];
    this.wish = null;
    this.slipX = this.slipY = 0;
    this.previous = null;
    this.lastSent = -Infinity;
  }

  private predict(now: number, dt: number): void {
    const { me, newest } = this;
    const spot = newest?.spots[me.id];
    if (!newest || !spot || !me.alive || newest.own.id !== me.id) return;
    const path: number[] = [];
    for (const t of this.queue) if (t.spots[me.id]) path.push(t.own.x, t.own.y);
    const fresh = this.previous !== newest;
    const seen = this.steers.findIndex((s) => s.seq === newest.own.ack);
    const at = this.replay(newest.own, seen, spot, now, path);
    if (fresh && this.previous) {
      // A diferença entre a previsão antiga e a nova some aos poucos, sem tranco.
      const old = this.previous.own;
      const oldSpot = this.previous.spots[me.id];
      if (oldSpot) {
        const was = this.replay(old, this.steers.findIndex((s) => s.seq === old.ack), oldSpot, now);
        this.slipX += was.x - at.x;
        this.slipY += was.y - at.y;
        if (Math.hypot(this.slipX, this.slipY) > 220) this.slipX = this.slipY = 0;
      }
    }
    if (fresh) {
      const kept = this.steers.findIndex((s) => s.seq === (this.previous ?? newest).own.ack);
      if (kept > 0) this.steers.splice(0, kept);
      this.previous = newest;
    }
    const fade = Math.exp(-dt * 9);
    this.slipX *= fade;
    this.slipY *= fade;
    me.x = at.x + this.slipX;
    me.y = at.y + this.slipY;
    me.dir = at.dir;
    let start = 0;
    if (!me.trail.length) while (start < path.length && this.world.isOwn(me, path[start], path[start + 1])) start += 2;
    me.ahead = path.slice(start);
  }

  /** Refaz, a partir de um estado confirmado, os comandos que o servidor ainda não tinha visto. */
  private replay(own: Own, seen: number, spot: Spot, now: number, path?: number[]): Motion {
    let m: Motion = { x: own.x, y: own.y, dir: own.dir };
    let i = seen;
    let t: number;
    let want = own.want;
    if (spot.flags & FLAG.waiting) {
      // Parada até o primeiro comando, que já define a direção.
      if (i + 1 >= this.steers.length) return m;
      i++;
      t = this.steers[i].at;
      m.dir = want = this.steers[i].want;
    } else {
      if (i < 0) return m;
      t = this.steers[i].at + own.ackAge;
    }
    t = Math.max(t, now - MAX_LEAD);
    let left = own.turbo;
    while (t < now - 1e-6) {
      while (i + 1 < this.steers.length && this.steers[i + 1].at <= t) want = this.steers[++i].want;
      const until = Math.min(now, t + STEP, this.steers[i + 1]?.at ?? Infinity);
      const speed = this.me.machine.speed * (left > 0 ? 1.4 : 1);
      m = advance(m, want, this.me.machine.turn, speed, until - t);
      left -= until - t;
      t = until;
      path?.push(m.x, m.y);
    }
    return m;
  }
}
