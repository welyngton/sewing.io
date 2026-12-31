import { describe, expect, it } from 'vitest';
import { Mirror } from '../src/net/Mirror';
import {
  decodeEnd, decodeSteer, decodeTick, decodeWelcome, encodeEnd, encodeOwn, encodeSteer, encodeTick, encodeWelcome, Reader, Writer,
} from '../src/net/protocol';
import { serverUrl } from '../src/net/server';
import { MACHINES } from '../src/sim/machines';
import { standings } from '../src/sim/standings';
import { World, type Player } from '../src/sim/World';

function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const STEP = 1 / 30;
const ROUND = { number: 3, endsAt: 1800 };

/** Sala de mentira: mesmo ciclo do servidor, com atraso de rede e tremulação nos dois sentidos. */
class FakeRoom {
  readonly world: World;
  readonly me: Player;
  readonly mirror: Mirror;
  now = 0;
  private ack = 0;
  private ackAt = 0;
  private steps = 0;
  private down: { at: number; data: Uint8Array }[] = [];
  private up: { at: number; data: Uint8Array }[] = [];

  constructor(seed: number, private readonly lag: number, private readonly wobble: number) {
    this.world = new World(seeded(seed), 60);
    this.world.fillWithBots();
    for (let i = 0; i < 300; i++) this.step();
    this.world.events = [];
    this.me = this.world.weakestBot()!;
    this.join();
    this.world.events = [];
    this.mirror = new Mirror(decodeWelcome(encodeWelcome(this.world, this.me.id, ROUND)), 3);
  }

  join(): void {
    if (this.me.alive) this.world.kill(this.me, null, 'covered');
    this.me.brain = null;
    this.me.human = true;
    this.me.name = 'Zé do Retalho';
    this.me.machine = MACHINES[6];
    this.world.spawn(this.me);
    this.me.waiting = true;
  }

  private step(): void {
    this.world.step(STEP);
    for (const p of this.world.players) if (!p.alive && !p.human && this.world.time > p.respawnAt) this.world.spawnBot(p);
  }

  private late(): number {
    return this.lag + Math.random() * this.wobble;
  }

  /** Um quadro de 1/60 s. */
  frame(want: number | null): void {
    this.now += 1 / 60;
    for (; this.up.length && this.up[0].at <= this.now; this.up.shift()) {
      const s = decodeSteer(this.up[0].data)!;
      if (!this.me.alive) continue;
      if (this.me.waiting) this.me.dir = s.want;
      this.me.waiting = false;
      this.me.want = s.want;
      this.ack = s.seq;
      this.ackAt = this.world.time;
    }
    if (Math.floor(this.now / STEP + 1e-6) > this.steps) {
      this.steps++;
      this.step();
      if (this.steps % 2 === 0) {
        const shared = encodeTick(this.world, this.world.events, this.world.pickups.map((_, i) => i));
        this.world.events = [];
        const data = encodeOwn(shared, this.me, this.ack, this.world.time - this.ackAt, this.world.time);
        // A conexão entrega em ordem.
        this.down.push({ at: Math.max(this.now + this.late(), this.down[this.down.length - 1]?.at ?? 0), data });
      }
    }
    for (; this.down.length && this.down[0].at <= this.now; this.down.shift()) this.mirror.receive(decodeTick(this.down[0].data), this.now);
    const order = this.mirror.steer(want, this.now);
    if (order) this.up.push({ at: Math.max(this.now + this.late(), this.up[this.up.length - 1]?.at ?? 0), data: encodeSteer(order.seq, order.want) });
    this.mirror.update(this.now);
  }

  /** Entrega o que está a caminho, com o jogo parado. */
  settle(): void {
    for (const d of this.down) this.mirror.receive(decodeTick(d.data), this.now);
    this.down = [];
    this.mirror.receive(decodeTick(encodeOwn(encodeTick(this.world, this.world.events, []), this.me, this.ack, 0, this.world.time)), this.now);
    this.world.events = [];
    this.mirror.update(this.now + 2);
  }
}

describe('cópia da sala no navegador', () => {
  it('termina igual ao servidor depois de minutos de partida', () => {
    const room = new FakeRoom(11, 0.075, 0.04);
    let want = 0;
    for (let i = 0; i < 60 * 150; i++) {
      if (i % 50 === 0) want += 1.3;
      if (!room.me.alive) room.join();
      room.frame(want);
    }
    room.settle();
    const { world } = room.mirror;
    expect(world.owner.findIndex((id, c) => id !== room.world.owner[c])).toBe(-1);
    expect(world.players.map((p) => [p.alive, p.cells, p.kills, p.name, p.machine.id, p.human]))
      .toEqual(room.world.players.map((p) => [p.alive, p.cells, p.kills, p.name, p.machine.id, p.human]));
  });

  it('responde ao comando na hora e acompanha o servidor sem trancos', () => {
    const room = new FakeRoom(5, 0.075, 0.03);
    const { me } = room.mirror;
    for (let i = 0; i < 40; i++) room.frame(null);
    let still = 0;
    const x = me.x;
    while (Math.abs(me.x - x) < 1 && still < 60) {
      room.frame(0);
      still++;
    }
    // Ida e volta do servidor levaria ao menos 8 quadros.
    expect(still).toBeLessThan(4);

    let worst = 0;
    let last = { x: me.x, y: me.y };
    for (let i = 0; i < 60 * 8 && me.alive && room.me.alive; i++) {
      room.frame(Math.sin(i / 25) * 2);
      worst = Math.max(worst, Math.hypot(me.x - last.x, me.y - last.y));
      last = { x: me.x, y: me.y };
    }
    // Um quadro normal anda 3,5 unidades (4,9 com óleo).
    expect(worst).toBeLessThan(9);
  });

  it('só o jogador usa a própria cor', () => {
    const { mirror } = new FakeRoom(2, 0.05, 0);
    expect(mirror.me.thread).toBe(3);
    expect(mirror.world.players.filter((p) => p.thread === 3)).toHaveLength(1);
  });
});

describe('fim da rodada', () => {
  it('classifica pela área no fim e soma as vidas de cada pessoa', () => {
    const world = new World(seeded(4), 12);
    world.fillWithBots();
    const [ana, bia] = world.players;
    ana.human = bia.human = true;
    ana.name = 'Ana';
    ana.cells = ana.bestCells = 5000;
    ana.kills = 2;
    bia.name = 'Bia';
    bia.bestCells = 9000;
    world.kill(bia, null, 'cut');
    world.kill(world.players[5], null, 'cut');

    const list = standings(world, new Map([[ana, { best: 7000, kills: 3 }]]));
    // Quem morreu fica no fim da lista; o adversário automático fora do mapa nem entra.
    expect(list).toHaveLength(11);
    expect(list[0]).toMatchObject({ name: 'Ana', cells: 5000, best: 7000, kills: 5 });
    expect(list[10]).toMatchObject({ name: 'Bia', cells: 0, best: 9000 });

    const end = decodeEnd(encodeEnd(list, 11, 15), (id) => id);
    expect(end.top).toHaveLength(5);
    expect(end.top[0]).toEqual({ place: 1, name: 'Ana', cells: 5000, thread: ana.id });
    expect(end).toMatchObject({ next: 15, you: { place: 11, cells: 0, best: 9000, kills: 0 } });
    expect(decodeEnd(encodeEnd(list, 0, 3), (id) => id).you).toBeNull();
  });
});

describe('mensagens', () => {
  it('cabem no plano de dados do celular', () => {
    const world = new World(seeded(1), 60);
    world.fillWithBots();
    world.events = [];
    let bytes = 0;
    for (let i = 0; i < 30 * 60; i++) {
      world.step(STEP);
      for (const p of world.players) if (!p.alive && world.time > p.respawnAt) world.spawnBot(p);
      if (i % 2) {
        bytes += encodeTick(world, world.events, []).length + 31;
        world.events = [];
      }
    }
    expect(bytes / 60).toBeLessThan(9000);
    expect(encodeWelcome(world, 1, ROUND).length).toBeLessThan(80_000);
  });

  it('recusa comandos malformados', () => {
    expect(decodeSteer(encodeSteer(7, 1.5))).toEqual({ seq: 7, want: 1.5 });
    for (const bad of [null, 'x', {}, new Uint8Array(5), encodeSteer(1, NaN), encodeSteer(1, Infinity)]) expect(decodeSteer(bad)).toBeNull();
  });

  it('guarda inteiros de qualquer tamanho', () => {
    const w = new Writer();
    const list = [0, 127, 128, 16383, 16384, 639_999];
    list.forEach((v) => w.int(v));
    const r = new Reader(w.done());
    expect(list.map(() => r.int())).toEqual(list);
  });

  it('entende o endereço do servidor', () => {
    expect(serverUrl('', undefined)).toBeNull();
    expect(serverUrl('', 'https://a.sslip.io/')).toBe('https://a.sslip.io');
    expect(serverUrl('?servidor=b.duckdns.org', 'https://a.sslip.io')).toBe('https://b.duckdns.org');
    expect(serverUrl('?servidor=javascript:alert(1)', undefined)).toBeNull();
  });
});
