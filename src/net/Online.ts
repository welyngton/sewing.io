import type { Player, World } from '../sim/World';
import { identity } from './identity';
import { Mirror } from './Mirror';
import { CLOSE, decodeEnd, decodeTick, decodeWelcome, encodeSteer, MSG, PROTOCOL, RETURN_WINDOW, type PlayOptions, type RoundEnd } from './protocol';

const seconds = () => performance.now() / 1000;
const TIMEOUT = 12_000;
/** Segundos sem notícia do servidor até tentar outra conexão. */
const SILENCE = 4;

function explain(code: number): string {
  if (code === CLOSE.outdated) return 'O jogo foi atualizado. Recarregue a página para jogar online.';
  if (code === CLOSE.full) return 'As salas estão cheias agora. Tente de novo em instantes ou jogue sozinho.';
  if (code === CLOSE.unavailable) return 'O servidor não abriu a sala. Se o limite grátis do dia acabou, ele volta às 21h (horário de Brasília). Enquanto isso, jogue sozinho.';
  return 'Não deu para conectar ao servidor. Tente de novo ou jogue sozinho.';
}

/** Uma sala online: recebe o estado do servidor e envia a direção do jogador. */
export class Online {
  private mirror!: Mirror;
  private socket: WebSocket | null = null;
  private seat: { room: number; token: string } | null = null;
  private heardAt = 0;
  /** Instante em que a conexão caiu, ou zero se está tudo bem. */
  private lostAt = 0;
  open = true;
  /** Resultado da rodada, enquanto a próxima não começa; `nextAt` é no relógio do navegador. */
  ended: (RoundEnd & { nextAt: number }) | null = null;
  /** O mapa foi refeito: a conexão voltou ou começou outra rodada. */
  onOpen: () => void = () => {};
  /** O jogador renasceu, ou entrou em outra rodada. */
  onSpawn: () => void = () => {};
  /** A sala acabou sem o jogador pedir. */
  onLost: (message: string) => void = () => {};

  private constructor(private readonly url: string, private options: PlayOptions) {}

  static async join(url: string, options: PlayOptions): Promise<Online> {
    const online = new Online(url, options);
    try {
      await online.connect();
    } catch (error) {
      online.close();
      throw error;
    }
    return online;
  }

  /** Abre uma conexão, na vaga que já era do jogador se houver. Resolve quando chega o retrato da sala. */
  private connect(): Promise<void> {
    const url = new URL(this.url.replace(/^http/, 'ws'));
    const { name, machine, thread } = this.options;
    const query: Record<string, string> = this.seat
      ? { sala: String(this.seat.room), volta: this.seat.token }
      : { nome: name, maquina: machine, cor: String(thread), chave: identity.key };
    url.search = new URLSearchParams({ v: String(PROTOCOL), ...query }).toString();

    return new Promise((ready, failed) => {
      const socket = new WebSocket(url);
      socket.binaryType = 'arraybuffer';
      this.socket = socket;
      this.heardAt = seconds();
      let welcomed = false;
      const end = (code: number) => {
        clearTimeout(timer);
        if (this.socket !== socket) return;
        this.socket = null;
        if (welcomed) this.dropped(code);
        else failed(Object.assign(new Error(explain(code)), { code }));
      };
      const timer = setTimeout(() => {
        end(0);
        socket.close();
      }, TIMEOUT);
      socket.onclose = (event) => end(event.code);
      socket.onmessage = ({ data }: MessageEvent<string | ArrayBuffer>) => {
        if (this.socket !== socket) return;
        this.heardAt = seconds();
        if (typeof data === 'string') {
          this.seat = JSON.parse(data);
          return;
        }
        const body = new Uint8Array(data, 1);
        const type = new Uint8Array(data)[0];
        if (type !== MSG.welcome) {
          if (!welcomed) return;
          if (type === MSG.tick) this.mirror.receive(decodeTick(body), seconds());
          else if (type === MSG.end) {
            const end = decodeEnd(body, (id) => this.world.byId(id).thread);
            this.ended = { ...end, nextAt: seconds() + end.next };
          }
          return;
        }
        welcomed = true;
        clearTimeout(timer);
        this.welcome(body);
        ready();
      };
    });
  }

  private welcome(data: Uint8Array): void {
    const old = this.mirror as Mirror | undefined;
    this.mirror = new Mirror(decodeWelcome(data), this.options.thread);
    this.mirror.onSpawn = () => this.onSpawn();
    this.lostAt = 0;
    this.ended = null;
    if (!old) return;
    if (old.round.number !== this.mirror.round.number) {
      this.onOpen();
      this.onSpawn();
      return;
    }
    if (old.me.alive && !this.mirror.me.alive) return this.lose('Sua máquina foi cortada enquanto a conexão voltava.');
    this.mirror.wish = old.wish;
    this.onOpen();
  }

  private dropped(code: number): void {
    if (!this.open) return;
    if (code === CLOSE.idle) return this.lose('Você ficou um tempo sem jogar e saiu da sala.');
    if (code >= 4000) return this.lose('A conexão com a sala caiu.');
    this.lostAt = seconds();
    void this.recover();
  }

  private async recover(): Promise<void> {
    for (let wait = 250; this.open && seconds() - this.lostAt < RETURN_WINDOW; wait *= 2) {
      try {
        return await this.connect();
      } catch (error) {
        const { code } = error as { code?: number };
        if (code === CLOSE.gone || code === CLOSE.outdated) break;
      }
      await new Promise((done) => setTimeout(done, wait));
    }
    this.lose('A conexão com a sala caiu.');
  }

  private lose(message: string): void {
    if (!this.open) return;
    this.close();
    this.onLost(message);
  }

  get world(): World {
    return this.mirror.world;
  }

  get me(): Player {
    return this.mirror.me;
  }

  /** Número da rodada, para perceber quando ela troca. */
  get round(): number {
    return this.mirror.round.number;
  }

  /** Segundos até o fim da rodada. */
  get remaining(): number {
    return Math.max(0, this.mirror.round.endsAt - this.world.time);
  }

  /** Segundos até a próxima rodada. */
  get untilNext(): number {
    return this.ended ? Math.max(0, this.ended.nextAt - seconds()) : 0;
  }

  get reconnecting(): boolean {
    return this.lostAt > 0;
  }

  /** Volta ao jogo depois de perder, na mesma sala. */
  play(options: PlayOptions): void {
    this.options = options;
    this.mirror.myThread = options.thread;
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(options));
    else this.lose('A conexão com a sala caiu.');
  }

  steer(want: number | null): void {
    if (this.socket?.readyState !== WebSocket.OPEN || this.lostAt || this.ended) return;
    const order = this.mirror.steer(want, seconds());
    if (order) this.socket.send(encodeSteer(order.seq, order.want));
  }

  update(): void {
    const now = seconds();
    // No celular, trocar de rede costuma deixar a conexão muda em vez de fechá-la.
    if (this.socket && !this.lostAt && now - this.heardAt > SILENCE) {
      const mute = this.socket;
      this.socket = null;
      mute.close(CLOSE.silent);
      this.dropped(0);
    }
    this.mirror.update(now);
  }

  close(): void {
    this.open = false;
    const { socket } = this;
    this.socket = null;
    socket?.close(1000);
  }
}
