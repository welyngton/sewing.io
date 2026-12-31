import { Client, type Room } from '@colyseus/sdk';
import type { Player, World } from '../sim/World';
import { Mirror } from './Mirror';
import { CLOSE, decodeTick, decodeWelcome, encodeSteer, MSG, PROTOCOL, ROOM, type PlayOptions } from './protocol';

const seconds = () => performance.now() / 1000;
const TIMEOUT = 12_000;

const OUTDATED = 'O jogo foi atualizado. Recarregue a página para jogar online.';

function explain(error: unknown): Error {
  const code = (error as { code?: number })?.code;
  if (code === CLOSE.outdated) return new Error(OUTDATED);
  if (code === 503) return new Error('As salas estão cheias agora. Tente de novo em instantes ou jogue sozinho.');
  return new Error('Não deu para conectar ao servidor. Tente de novo ou jogue sozinho.');
}

/** Uma sala online: recebe o estado do servidor e envia a direção do jogador. */
export class Online {
  private mirror!: Mirror;
  private thread: number;
  open = true;
  /** O mapa foi refeito, porque a conexão voltou. */
  onOpen: () => void = () => {};
  /** O jogador renasceu. */
  onSpawn: () => void = () => {};
  /** A sala acabou sem o jogador pedir. */
  onLost: (message: string) => void = () => {};

  private constructor(private readonly room: Room, options: PlayOptions) {
    this.thread = options.thread;
  }

  static async join(url: string, options: PlayOptions): Promise<Online> {
    let late = false;
    let timer: ReturnType<typeof setTimeout>;
    const expired = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        late = true;
        reject(new Error('timeout'));
      }, TIMEOUT);
    });
    const joining = new Client(url).joinOrCreate(ROOM, { ...options, protocol: PROTOCOL }).then((room) => {
      if (late) void room.leave();
      return room;
    });
    try {
      const room = await Promise.race([joining, expired]);
      const online = new Online(room, options);
      await Promise.race([online.listen(), expired]).catch((error) => {
        online.close();
        throw error;
      });
      return online;
    } catch (error) {
      throw explain(error);
    } finally {
      clearTimeout(timer!);
    }
  }

  /** Resolve quando o primeiro retrato da sala chega. */
  private listen(): Promise<void> {
    return new Promise((ready, failed) => {
      this.room.onMessage(MSG.welcome, (data: Uint8Array) => {
        const first = !this.mirror;
        this.mirror = new Mirror(decodeWelcome(data), this.thread);
        this.mirror.onSpawn = () => this.onSpawn();
        if (first) ready();
        else this.onOpen();
      });
      this.room.onMessage(MSG.tick, (data: Uint8Array) => this.mirror?.receive(decodeTick(data), seconds()));
      this.room.onLeave((code) => {
        if (!this.open) return;
        this.open = false;
        failed(new Error('closed'));
        this.onLost(code === CLOSE.idle ? 'Você ficou um tempo sem jogar e saiu da sala.' : 'A conexão com a sala caiu.');
      });
    });
  }

  get world(): World {
    return this.mirror.world;
  }

  get me(): Player {
    return this.mirror.me;
  }

  /** Volta ao jogo depois de perder, na mesma sala. */
  play(options: PlayOptions): void {
    this.thread = options.thread;
    this.mirror.myThread = options.thread;
    this.room.send(MSG.play, options);
  }

  steer(want: number | null): void {
    const order = this.mirror.steer(want, seconds());
    if (order) this.room.sendBytes(MSG.steer, encodeSteer(order.seq, order.want));
  }

  update(): void {
    this.mirror.update(seconds());
  }

  close(): void {
    if (!this.open) return;
    this.open = false;
    void this.room.leave();
  }
}
