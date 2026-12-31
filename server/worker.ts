import { CLOSE, PROTOCOL } from '../src/net/protocol';
import type { Env } from './env';

export { GameRoom } from './GameRoom';

/** O navegador não lê o motivo de uma conexão recusada; por isso ela abre e fecha em seguida, com um código. */
function refuse(code: number): Response {
  const [client, server] = Object.values(new WebSocketPair());
  server.accept();
  server.close(code);
  return new Response(null, { status: 101, webSocket: client });
}

function allowed(origin: string | null, env: Env): boolean {
  if (!origin) return false;
  return env.ORIGINS.split(',').includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

/** Porta de entrada: confere o pedido e o leva para a primeira sala com vaga. */
export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (request.headers.get('Upgrade') !== 'websocket') {
      return url.pathname === '/' ? Response.json({ ok: true, jogo: 'Sewing.io', protocolo: PROTOCOL }) : new Response(null, { status: 404 });
    }
    if (!allowed(request.headers.get('Origin'), env)) return new Response(null, { status: 403 });
    if (url.searchParams.get('v') !== String(PROTOCOL)) return refuse(CLOSE.outdated);

    const back = Number(url.searchParams.get('sala'));
    const rooms = Array.from({ length: env.MAX_ROOMS }, (_, i) => i + 1).filter((n) => !back || n === back);
    try {
      for (const n of rooms) {
        url.searchParams.set('sala', String(n));
        // A Cloudflare ainda não abre salas na América do Sul e usa o leste dos EUA; com `sam`, a sala nova fica no lugar mais próximo que houver.
        const room = env.ROOMS.get(env.ROOMS.idFromName(`sala-${n}`), { locationHint: 'sam' });
        const answer = await room.fetch(new Request(url, request));
        if (answer.status !== 503) return answer;
      }
    } catch (error) {
      console.error(error);
      return refuse(CLOSE.unavailable);
    }
    return refuse(back ? CLOSE.gone : CLOSE.full);
  },
} satisfies ExportedHandler<Env>;
