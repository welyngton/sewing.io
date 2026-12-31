import { DurableObject } from 'cloudflare:workers';
import {
  CLOSE, MSG, NAME_MAX, RETURN_WINDOW, decodeSteer, encodeOwn, encodeTick, encodeWelcome, frame, type PlayOptions,
} from '../src/net/protocol';
import { MACHINES, THREADS } from '../src/sim/machines';
import { World, type Player } from '../src/sim/World';
import type { Env } from './env';

/** Competidores por sala: pessoas e, no que sobrar, adversários automáticos. */
const SLOTS = 60;
const STEP = 1 / 30;
/** Envia o estado a cada 2 passos: 15 vezes por segundo. */
const SEND_EVERY = 2;
/** Segundos sem jogar até liberar a vaga. */
const IDLE = 90;
/** Mensagens recebidas contam no limite diário: quem passa disso por segundo é desligado. */
const MAX_PER_SECOND = 40;

interface Seat {
  readonly token: string;
  readonly player: Player;
  /** Nulo enquanto a conexão caiu e a vaga espera a pessoa voltar. */
  socket: WebSocket | null;
  droppedAt: number;
  ack: number;
  ackAt: number;
  activeAt: number;
  received: number;
  receivedSince: number;
}

function clean(options: Partial<Record<keyof PlayOptions, unknown>>): PlayOptions & { machine: string } {
  const name = String(options.name ?? '').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').trim();
  const thread = Number(options.thread);
  return {
    name: [...name].slice(0, NAME_MAX).join('') || 'Visitante',
    machine: String(options.machine),
    thread: Number.isInteger(thread) && THREADS[thread] ? thread : 0,
  };
}

/** Uma sala: roda a partida enquanto houver gente e desliga quando esvazia, para não gastar o tempo grátis. */
export class GameRoom extends DurableObject<Env> {
  private world: World | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly seats = new Map<string, Seat>();
  private sent: string[] = [];
  private last = 0;
  private debt = 0;
  private steps = 0;

  async fetch(request: Request): Promise<Response> {
    const query = new URL(request.url).searchParams;
    const token = query.get('volta');
    let seat = token ? this.seats.get(token) : undefined;
    if (token ? !seat : this.seats.size >= Math.min(SLOTS, this.env.PEOPLE_PER_ROOM)) return new Response(null, { status: 503 });

    const world = (this.world ??= this.open());
    if (!seat) {
      const player = world.weakestBot();
      if (!player) return new Response(null, { status: 503 });
      seat = {
        token: crypto.randomUUID(), player, socket: null, droppedAt: 0,
        ack: 0, ackAt: world.time, activeAt: world.time, received: 0, receivedSince: 0,
      };
      this.seats.set(seat.token, seat);
      this.enter(player, { name: query.get('nome') ?? '', machine: query.get('maquina'), thread: query.get('cor') });
    }
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    server.binaryType = 'arraybuffer';
    const old = seat.socket;
    seat.socket = null;
    seat.droppedAt = 0;
    old?.close(1000);
    // As mudanças até aqui já estão no retrato; quem estava na sala as recebe agora.
    this.flush();
    if (!this.seats.has(seat.token)) return new Response(null, { status: 503 });
    // A cópia nova recomeça a contagem dos comandos.
    seat.ack = 0;
    seat.socket = server;
    this.listen(server, seat);
    server.send(JSON.stringify({ room: Number(query.get('sala')), token: seat.token }));
    server.send(frame(MSG.welcome, encodeWelcome(world, seat.player.id)));
    return new Response(null, { status: 101, webSocket: client });
  }

  private open(): World {
    const world = new World(Math.random, SLOTS);
    this.world = world;
    world.fillWithBots();
    // Adianta a partida para a sala já abrir com tecidos no mapa.
    for (let i = 0; i < 14 / STEP; i++) {
      world.step(STEP);
      this.replaceBots(world);
    }
    world.events = [];
    this.sent = world.pickups.map(pickupKey);
    this.last = Date.now();
    this.debt = 0;
    this.timer = setInterval(() => this.loop(world), STEP * 1000);
    return world;
  }

  private shut(): void {
    clearInterval(this.timer);
    this.world = null;
  }

  private listen(socket: WebSocket, seat: Seat): void {
    socket.addEventListener('message', ({ data }) => {
      if (seat.socket !== socket || !this.world) return;
      if (this.world.time - seat.receivedSince >= 1) {
        seat.received = 0;
        seat.receivedSince = this.world.time;
      }
      if (++seat.received > MAX_PER_SECOND) return this.remove(seat, CLOSE.abuse);
      if (typeof data === 'string') this.again(this.world, seat, data);
      else if (data instanceof ArrayBuffer) this.steer(this.world, seat, new Uint8Array(data));
    });
    const dropped = (code: number) => {
      if (seat.socket !== socket || !this.world) return;
      // 1000 e 1001: a pessoa saiu. Nos outros casos a máquina segue em frente, à espera da conexão.
      if (code === 1000 || code === 1001) this.remove(seat, 1000);
      else this.drop(seat);
    };
    socket.addEventListener('close', (event) => dropped(event.code ?? 0));
    socket.addEventListener('error', () => dropped(0));
  }

  private drop(seat: Seat): void {
    seat.socket = null;
    seat.droppedAt = this.world!.time;
  }

  private remove(seat: Seat, code: number): void {
    const { world } = this;
    if (!world || !this.seats.delete(seat.token)) return;
    try {
      seat.socket?.close(code);
    } catch {
      // Já estava fechada.
    }
    seat.socket = null;
    const { player } = seat;
    if (player.alive) world.kill(player, null, 'covered');
    player.human = false;
    player.respawnAt = world.time + 2;
    if (!this.seats.size) this.shut();
  }

  private enter(p: Player, options: Partial<Record<keyof PlayOptions, unknown>>): void {
    const world = this.world!;
    if (p.alive) world.kill(p, null, 'covered');
    const { name, machine, thread } = clean(options);
    p.brain = null;
    p.human = true;
    p.name = name;
    p.thread = thread;
    p.machine = MACHINES.find((m) => m.id === machine) ?? MACHINES[0];
    world.spawn(p);
    p.waiting = true;
  }

  private again(world: World, seat: Seat, data: string): void {
    if (seat.player.alive || data.length > 500) return;
    let options: unknown;
    try {
      options = JSON.parse(data);
    } catch {
      return;
    }
    seat.activeAt = world.time;
    this.enter(seat.player, typeof options === 'object' && options ? options : {});
  }

  private steer(world: World, seat: Seat, data: Uint8Array): void {
    const order = decodeSteer(data);
    const p = seat.player;
    if (!order || !p.alive) return;
    if (p.waiting) p.dir = order.want;
    p.waiting = false;
    p.want = order.want;
    seat.ack = order.seq;
    seat.ackAt = seat.activeAt = world.time;
  }

  private loop(world: World): void {
    const now = Date.now();
    // Se o servidor engasgar, o jogo fica mais lento em vez de dar um salto.
    this.debt = Math.min(0.25, this.debt + (now - this.last) / 1000);
    this.last = now;
    while (this.debt >= STEP && this.world === world) {
      this.debt -= STEP;
      world.step(STEP);
      this.replaceBots(world);
      if (++this.steps % SEND_EVERY === 0) this.flush();
    }
  }

  private replaceBots(world: World): void {
    for (const p of world.players) if (!p.alive && !p.human && world.time > p.respawnAt) world.spawnBot(p);
  }

  /** Envia o que mudou desde o último envio e libera as vagas abandonadas. */
  private flush(): void {
    const { world } = this;
    if (!world) return;
    const pickups: number[] = [];
    world.pickups.forEach((k, i) => {
      const key = pickupKey(k);
      if (key === this.sent[i]) return;
      this.sent[i] = key;
      pickups.push(i);
    });
    const shared = encodeTick(world, world.events, pickups);
    world.events = [];
    for (const seat of [...this.seats.values()]) {
      if (world.time - seat.activeAt > IDLE) {
        this.remove(seat, CLOSE.idle);
      } else if (!seat.socket) {
        if (seat.droppedAt && world.time - seat.droppedAt > RETURN_WINDOW) this.remove(seat, 1000);
      } else {
        try {
          seat.socket.send(frame(MSG.tick, encodeOwn(shared, seat.player, seat.ack, world.time - seat.ackAt, world.time)));
        } catch {
          this.drop(seat);
        }
      }
    }
  }
}

function pickupKey(k: { alive: boolean; x: number; y: number }): string {
  return k.alive ? `${k.x},${k.y}` : '';
}
