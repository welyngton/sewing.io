import { Room, ServerError, type Client } from '@colyseus/core';
import {
  CLOSE, MSG, NAME_MAX, PROTOCOL, decodeSteer, encodeOwn, encodeTick, encodeWelcome, type PlayOptions,
} from '../src/net/protocol';
import { MACHINES, THREADS } from '../src/sim/machines';
import { World, type Player } from '../src/sim/World';

const limit = (name: string, fallback: number) => Number(process.env[name]) || fallback;

/** Competidores por sala: pessoas e, no que sobrar, adversários automáticos. */
const SLOTS = 60;
const PEOPLE = Math.min(SLOTS, limit('PEOPLE_PER_ROOM', 30));
const MAX_ROOMS = limit('MAX_ROOMS', 8);
const STEP = 1 / 30;
/** Envia o estado a cada 2 passos: 15 vezes por segundo. */
const SEND_EVERY = 2;
/** Segundos sem jogar até liberar a vaga. */
const IDLE = 90;

export const load = { rooms: 0, people: 0 };

interface Seat { player: Player; ack: number; ackAt: number; activeAt: number }

function clean(options: Partial<PlayOptions> | undefined): { name: string; machine: (typeof MACHINES)[number]; thread: number } {
  const name = String(options?.name ?? '').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').trim();
  const thread = Number(options?.thread);
  return {
    name: [...name].slice(0, NAME_MAX).join('') || 'Visitante',
    machine: MACHINES.find((m) => m.id === options?.machine) ?? MACHINES[0],
    thread: Number.isInteger(thread) && THREADS[thread] ? thread : 0,
  };
}

export class GameRoom extends Room {
  maxClients = PEOPLE;
  maxMessagesPerSecond = 60;
  patchRate = null;

  private world!: World;
  private readonly seats = new Map<string, Seat>();
  private sent: string[] = [];
  private last = 0;
  private debt = 0;
  private steps = 0;
  private counted = false;

  onCreate(): void {
    if (load.rooms >= MAX_ROOMS) throw new ServerError(503, 'Servidor cheio');
    load.rooms++;
    this.counted = true;
    this.onMessageBytes(MSG.steer, (client, data) => this.steer(client, data));
    this.onMessage(MSG.play, (client, data) => this.again(client, data));
    this.world = new World(Math.random, SLOTS);
    this.world.fillWithBots();
    // Adianta a partida para a sala já abrir com tecidos no mapa.
    for (let i = 0; i < 14 / STEP; i++) {
      this.world.step(STEP);
      this.replaceBots();
    }
    this.world.events = [];
    this.sent = this.world.pickups.map(pickupKey);
    this.last = performance.now();
    this.setTimestep(() => this.loop(), STEP * 1000);
  }

  onJoin(client: Client, options?: Partial<PlayOptions> & { protocol?: number }): void {
    if (options?.protocol !== PROTOCOL) throw new ServerError(CLOSE.outdated, 'Versão diferente');
    const player = this.world.weakestBot();
    if (!player) throw new ServerError(503, 'Sala cheia');
    load.people++;
    this.seats.set(client.sessionId, { player, ack: 0, ackAt: 0, activeAt: this.world.time });
    this.enter(player, options);
    // As mudanças até aqui já estão no retrato; quem estava na sala as recebe no próximo envio.
    this.flush(client);
    client.sendBytes(MSG.welcome, encodeWelcome(this.world, player.id));
  }

  onDrop(client: Client): void {
    // A máquina segue em frente por alguns segundos, à espera de a conexão voltar.
    void this.allowReconnection(client, 12).catch(() => {});
  }

  onReconnect(client: Client): void {
    const seat = this.seats.get(client.sessionId);
    if (!seat) return;
    this.flush(client);
    client.sendBytes(MSG.welcome, encodeWelcome(this.world, seat.player.id));
  }

  onLeave(client: Client): void {
    const seat = this.seats.get(client.sessionId);
    if (!seat) return;
    this.seats.delete(client.sessionId);
    load.people--;
    const { player } = seat;
    if (player.alive) this.world.kill(player, null, 'covered');
    player.human = false;
    player.respawnAt = this.world.time + 2;
  }

  onDispose(): void {
    if (this.counted) load.rooms--;
  }

  onUncaughtException(error: Error, method: string): void {
    // Recusas esperadas (sala cheia, versão antiga) não precisam do rastro completo.
    const cause = error.cause ?? error;
    if (cause instanceof ServerError) console.warn(`Recusa em ${method}: ${cause.message}`);
    else console.error(`Erro em ${method}:`, cause);
  }

  private enter(p: Player, options: Partial<PlayOptions> | undefined): void {
    if (p.alive) this.world.kill(p, null, 'covered');
    p.brain = null;
    p.human = true;
    Object.assign(p, clean(options));
    this.world.spawn(p);
    p.waiting = true;
  }

  private again(client: Client, data: unknown): void {
    const seat = this.seats.get(client.sessionId);
    if (!seat || seat.player.alive) return;
    seat.activeAt = this.world.time;
    this.enter(seat.player, typeof data === 'object' && data ? data : undefined);
  }

  private steer(client: Client, data: unknown): void {
    const seat = this.seats.get(client.sessionId);
    const order = decodeSteer(data);
    if (!seat || !order || !seat.player.alive) return;
    const p = seat.player;
    if (p.waiting) p.dir = order.want;
    p.waiting = false;
    p.want = order.want;
    seat.ack = order.seq;
    seat.ackAt = seat.activeAt = this.world.time;
  }

  private loop(): void {
    const now = performance.now();
    // Se a máquina engasgar, o jogo fica mais lento em vez de dar um salto.
    this.debt = Math.min(0.25, this.debt + (now - this.last) / 1000);
    this.last = now;
    while (this.debt >= STEP) {
      this.debt -= STEP;
      this.world.step(STEP);
      this.replaceBots();
      if (++this.steps % SEND_EVERY === 0) this.flush();
    }
  }

  private replaceBots(): void {
    const { world } = this;
    for (const p of world.players) if (!p.alive && !p.human && world.time > p.respawnAt) world.spawnBot(p);
  }

  /** Envia o que mudou desde o último envio. */
  private flush(except?: Client): void {
    const { world } = this;
    const pickups: number[] = [];
    world.pickups.forEach((k, i) => {
      const key = pickupKey(k);
      if (key === this.sent[i]) return;
      this.sent[i] = key;
      pickups.push(i);
    });
    const shared = encodeTick(world, world.events, pickups);
    world.events = [];
    for (const client of this.clients) {
      const seat = this.seats.get(client.sessionId);
      if (!seat || client === except) continue;
      if (world.time - seat.activeAt > IDLE) {
        client.leave(CLOSE.idle);
        continue;
      }
      client.sendBytes(MSG.tick, encodeOwn(shared, seat.player, seat.ack, world.time - seat.ackAt, world.time));
    }
  }
}

function pickupKey(k: { alive: boolean; x: number; y: number }): string {
  return k.alive ? `${k.x},${k.y}` : '';
}
