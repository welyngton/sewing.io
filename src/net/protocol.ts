import { GRID } from '../sim/config';
import { MACHINES, THREADS } from '../sim/machines';
import type { Standing } from '../sim/standings';
import type { DeathCause, PickupKind, Player, World, WorldEvent } from '../sim/World';

/** Aumente a cada mudança no formato das mensagens ou nas regras: jogo e servidor precisam ter o mesmo número. */
export const PROTOCOL = 4;
export const NAME_MAX = 16;

/** Segundos em que a vaga de quem perdeu a conexão fica guardada. */
export const RETURN_WINDOW = 12;

/** Tipos de mensagem do servidor, no primeiro byte. O navegador só manda direções (binário) e pedidos de jogar de novo (texto). */
export const MSG = { welcome: 1, tick: 2, end: 3 } as const;
/** Códigos com que o servidor encerra uma conexão. */
export const CLOSE = { idle: 4100, outdated: 4101, full: 4102, unavailable: 4103, gone: 4104, abuse: 4105, silent: 4106 } as const;

export interface PlayOptions { name: string; machine: string; thread: number }

const KINDS: PickupKind[] = ['oleo', 'dedal', 'bobina'];
const CAUSES: DeathCause[] = ['cut', 'covered'];
/** Posições viajam em 1/3 de unidade, para caber em 16 bits. */
const FINE = 3;
const TAU = Math.PI * 2;

export const FLAG = { outside: 1, turbo: 2, wide: 4, shield: 8, grace: 16, waiting: 32 } as const;

export class Writer {
  private buf: Uint8Array<ArrayBuffer> = new Uint8Array(1024);
  private view = new DataView(this.buf.buffer);
  private at = 0;

  private room(n: number): number {
    const at = this.at;
    if (at + n > this.buf.length) {
      const bigger = new Uint8Array(Math.max(this.buf.length * 2, at + n));
      bigger.set(this.buf);
      this.buf = bigger;
      this.view = new DataView(bigger.buffer);
    }
    this.at += n;
    return at;
  }

  u8(v: number): void { const at = this.room(1); this.view.setUint8(at, v); }
  u16(v: number): void { const at = this.room(2); this.view.setUint16(at, v); }
  f32(v: number): void { const at = this.room(4); this.view.setFloat32(at, v); }
  f64(v: number): void { const at = this.room(8); this.view.setFloat64(at, v); }

  /** Inteiro sem sinal de tamanho variável. */
  int(v: number): void {
    while (v > 127) {
      this.u8((v & 127) | 128);
      v >>>= 7;
    }
    this.u8(v);
  }

  bytes(v: Uint8Array): void {
    const at = this.room(v.length);
    this.buf.set(v, at);
  }

  text(v: string): void {
    const raw = new TextEncoder().encode(v);
    this.int(raw.length);
    this.bytes(raw);
  }

  done(): Uint8Array<ArrayBuffer> { return this.buf.slice(0, this.at); }
}

export class Reader {
  private readonly view: DataView;
  private at = 0;

  constructor(private readonly buf: Uint8Array) {
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }

  u8(): number { return this.view.getUint8(this.at++); }
  u16(): number { this.at += 2; return this.view.getUint16(this.at - 2); }
  f32(): number { this.at += 4; return this.view.getFloat32(this.at - 4); }
  f64(): number { this.at += 8; return this.view.getFloat64(this.at - 8); }

  int(): number {
    let v = 0;
    for (let shift = 0; ; shift += 7) {
      const b = this.u8();
      v |= (b & 127) << shift;
      if (b < 128) return v >>> 0;
    }
  }

  text(): string {
    const n = this.int();
    this.at += n;
    return new TextDecoder().decode(this.buf.subarray(this.at - n, this.at));
  }
}

export function frame(type: number, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(body.length + 1);
  out[0] = type;
  out.set(body, 1);
  return out;
}

/** Células vizinhas viram trechos (início, tamanho): uma captura inteira cabe em poucos bytes. */
function writeCells(w: Writer, cells: number[]): void {
  const sorted = [...cells].sort((a, b) => a - b);
  const runs: number[] = [];
  for (let i = 0; i < sorted.length; ) {
    let n = 1;
    while (sorted[i + n] === sorted[i] + n) n++;
    runs.push(sorted[i], n);
    i += n;
  }
  w.int(runs.length / 2);
  let last = 0;
  for (let i = 0; i < runs.length; i += 2) {
    w.int(runs[i] - last);
    w.int(runs[i + 1]);
    last = runs[i] + runs[i + 1];
  }
}

function readCells(r: Reader): number[] {
  const cells: number[] = [];
  let at = 0;
  for (let n = r.int(); n > 0; n--) {
    at += r.int();
    for (let k = r.int(); k > 0; k--) cells.push(at++);
  }
  return cells;
}

export interface Look { name: string; human: boolean; machine: number; thread: number }

function writeLook(w: Writer, p: Player): void {
  w.text(p.name);
  w.u8(p.human ? 1 : 0);
  w.u8(MACHINES.indexOf(p.machine));
  w.u8(p.thread);
}

function readLook(r: Reader): Look {
  return { name: r.text(), human: r.u8() === 1, machine: r.u8() % MACHINES.length, thread: r.u8() % THREADS.length };
}

export interface Spot { x: number; y: number; dir: number; flags: number }

function writeSpots(w: Writer, world: World): void {
  const alive = world.players.filter((p) => p.alive);
  w.u8(alive.length);
  for (const p of alive) {
    w.u8(p.id);
    w.u16(Math.round(p.x * FINE));
    w.u16(Math.round(p.y * FINE));
    w.u8(Math.round(((((p.dir % TAU) + TAU) % TAU) / TAU) * 256) & 255);
    const { time } = world;
    w.u8(
      (p.outside ? FLAG.outside : 0) | (time < p.turboUntil ? FLAG.turbo : 0) | (time < p.wideUntil ? FLAG.wide : 0) |
      (p.shield ? FLAG.shield : 0) | (time < p.graceUntil ? FLAG.grace : 0) | (p.waiting ? FLAG.waiting : 0),
    );
  }
}

function readSpots(r: Reader): Spot[] {
  const spots: Spot[] = [];
  for (let n = r.u8(); n > 0; n--) {
    spots[r.u8()] = { x: r.u16() / FINE, y: r.u16() / FINE, dir: (r.u8() / 256) * TAU, flags: r.u8() };
  }
  return spots;
}

export interface PickupState { index: number; kind: PickupKind; alive: boolean; x: number; y: number }

function writePickups(w: Writer, world: World, which: number[]): void {
  w.int(which.length);
  for (const i of which) {
    const k = world.pickups[i];
    w.u8(i);
    w.u8(KINDS.indexOf(k.kind) * 2 + (k.alive ? 1 : 0));
    w.u16(Math.round(k.x * FINE));
    w.u16(Math.round(k.y * FINE));
  }
}

function readPickups(r: Reader): PickupState[] {
  const list: PickupState[] = [];
  for (let n = r.int(); n > 0; n--) {
    const index = r.u8();
    const bits = r.u8();
    list.push({ index, kind: KINDS[bits >> 1], alive: (bits & 1) === 1, x: r.u16() / FINE, y: r.u16() / FINE });
  }
  return list;
}

export type NetEvent =
  | { type: 'spawn'; id: number; look: Look; x: number; y: number }
  | { type: 'death'; id: number; by: number; cause: DeathCause }
  | { type: 'capture'; id: number; atX: number; atY: number; cells: number[] }
  | { type: 'shield'; id: number }
  | { type: 'pickup'; id: number; kind: PickupKind };

function writeEvents(w: Writer, events: WorldEvent[]): void {
  w.int(events.length);
  for (const e of events) {
    w.u8(['spawn', 'death', 'capture', 'shield', 'pickup'].indexOf(e.type));
    w.u8(e.player.id);
    if (e.type === 'spawn') {
      writeLook(w, e.player);
      // Sem arredondar: o retalho inicial precisa cair nas mesmas células.
      w.f64(e.x);
      w.f64(e.y);
    } else if (e.type === 'death') {
      w.u8(e.by?.id ?? 0);
      w.u8(CAUSES.indexOf(e.cause));
    } else if (e.type === 'capture') {
      w.u16(e.atX);
      w.u16(e.atY);
      writeCells(w, e.gain);
    } else if (e.type === 'pickup') w.u8(KINDS.indexOf(e.kind));
  }
}

function readEvents(r: Reader): NetEvent[] {
  const events: NetEvent[] = [];
  for (let n = r.int(); n > 0; n--) {
    const type = r.u8();
    const id = r.u8();
    if (type === 0) events.push({ type: 'spawn', id, look: readLook(r), x: r.f64(), y: r.f64() });
    else if (type === 1) events.push({ type: 'death', id, by: r.u8(), cause: CAUSES[r.u8()] });
    else if (type === 2) events.push({ type: 'capture', id, atX: r.u16(), atY: r.u16(), cells: readCells(r) });
    else if (type === 3) events.push({ type: 'shield', id });
    else events.push({ type: 'pickup', id, kind: KINDS[r.u8()] });
  }
  return events;
}

/** Estado exato da própria máquina, base da previsão no navegador. */
export interface Own {
  id: number;
  /** Último comando recebido e há quanto tempo de jogo ele vale. */
  ack: number;
  ackAge: number;
  x: number;
  y: number;
  dir: number;
  want: number;
  turbo: number;
  wide: number;
}

export interface Tick { time: number; events: NetEvent[]; pickups: PickupState[]; spots: Spot[]; own: Own }

/** Parte igual para todos na sala. */
export function encodeTick(world: World, events: WorldEvent[], pickups: number[]): Uint8Array {
  const w = new Writer();
  w.f64(world.time);
  writeEvents(w, events);
  writePickups(w, world, pickups);
  writeSpots(w, world);
  return w.done();
}

/** Acrescenta à parte comum o que é só de um jogador. */
export function encodeOwn(shared: Uint8Array, p: Player, ack: number, ackAge: number, time: number): Uint8Array {
  const w = new Writer();
  w.bytes(shared);
  w.u8(p.id);
  w.u16(ack);
  for (const v of [ackAge, p.x, p.y, p.dir % TAU, p.want, Math.max(0, p.turboUntil - time), Math.max(0, p.wideUntil - time)]) w.f32(v);
  return w.done();
}

export function decodeTick(data: Uint8Array): Tick {
  const r = new Reader(data);
  return {
    time: r.f64(),
    events: readEvents(r),
    pickups: readPickups(r),
    spots: readSpots(r),
    own: {
      id: r.u8(), ack: r.u16(), ackAge: r.f32(),
      x: r.f32(), y: r.f32(), dir: r.f32(), want: r.f32(), turbo: r.f32(), wide: r.f32(),
    },
  };
}

export interface WelcomePlayer { look: Look; kills: number; bestCells: number; trail: number[] }
/** Rodada em andamento; `endsAt` é no relógio da sala. */
export interface Round { number: number; endsAt: number }

export interface Welcome {
  round: Round;
  you: number;
  time: number;
  players: WelcomePlayer[];
  pickups: PickupState[];
  spots: Spot[];
  owner: Uint8Array;
}

/** Retrato completo da sala, para quem chega ou volta. */
export function encodeWelcome(world: World, you: number, round: Round): Uint8Array {
  const w = new Writer();
  w.int(round.number);
  w.f64(round.endsAt);
  w.u8(you);
  w.f64(world.time);
  w.u8(world.players.length);
  for (const p of world.players) {
    writeLook(w, p);
    w.int(p.kills);
    w.int(p.bestCells);
    w.int(p.trail.length);
    for (const v of p.trail) w.u16(Math.round(v * FINE));
  }
  writePickups(w, world, world.pickups.map((_, i) => i));
  writeSpots(w, world);
  const { owner } = world;
  for (let i = 0; i < owner.length; ) {
    let n = 1;
    while (i + n < owner.length && owner[i + n] === owner[i]) n++;
    w.u8(owner[i]);
    w.int(n);
    i += n;
  }
  return w.done();
}

export function decodeWelcome(data: Uint8Array): Welcome {
  const r = new Reader(data);
  const round = { number: r.int(), endsAt: r.f64() };
  const you = r.u8();
  const time = r.f64();
  const players: WelcomePlayer[] = [];
  for (let n = r.u8(); n > 0; n--) {
    const look = readLook(r);
    const kills = r.int();
    const bestCells = r.int();
    const trail: number[] = [];
    for (let k = r.int(); k > 0; k--) trail.push(r.u16() / FINE);
    players.push({ look, kills, bestCells, trail });
  }
  const pickups = readPickups(r);
  const spots = readSpots(r);
  const owner = new Uint8Array(GRID * GRID);
  for (let i = 0; i < owner.length; ) {
    const id = r.u8();
    const n = r.int();
    if (!n) throw new Error('Mapa inválido');
    owner.fill(id, i, i + n);
    i += n;
  }
  return { round, you, time, players, pickups, spots, owner };
}

/** Primeiras posições mostradas no fim da rodada. */
const PODIUM = 5;

export interface EndRow { place: number; name: string; cells: number; thread: number }
export interface RoundEnd {
  /** Segundos até a próxima rodada. */
  next: number;
  top: EndRow[];
  /** Nulo para quem chegou depois do fim. */
  you: { place: number; cells: number; best: number; kills: number } | null;
}

/** Fim da rodada para um jogador, que está na posição `place` (zero se não participou). */
export function encodeEnd(list: Standing[], place: number, next: number): Uint8Array {
  const w = new Writer();
  w.f32(next);
  const top = list.slice(0, PODIUM);
  w.u8(top.length);
  for (const s of top) {
    w.text(s.name);
    w.int(s.cells);
    w.u8(s.player.id);
  }
  w.u8(place);
  const own = list[place - 1];
  if (own) for (const v of [own.cells, own.best, own.kills]) w.int(v);
  return w.done();
}

/** `threadOf` dá a cor com que cada competidor aparece nesta tela. */
export function decodeEnd(data: Uint8Array, threadOf: (id: number) => number): RoundEnd {
  const r = new Reader(data);
  const next = r.f32();
  const top: EndRow[] = [];
  for (let n = r.u8(), place = 1; place <= n; place++) top.push({ place, name: r.text(), cells: r.int(), thread: threadOf(r.u8()) });
  const place = r.u8();
  return { next, top, you: place ? { place, cells: r.int(), best: r.int(), kills: r.int() } : null };
}

export function encodeSteer(seq: number, want: number): Uint8Array<ArrayBuffer> {
  const w = new Writer();
  w.u16(seq);
  w.f32(want % TAU);
  return w.done();
}

/** Nulo se a mensagem não fizer sentido: ela vem de fora e não é confiável. */
export function decodeSteer(data: unknown): { seq: number; want: number } | null {
  if (!(data instanceof Uint8Array) || data.length !== 6) return null;
  const r = new Reader(data);
  const seq = r.u16();
  const want = r.f32();
  return Number.isFinite(want) && Math.abs(want) < 100 ? { seq, want } : null;
}
