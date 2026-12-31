import { CLOSE, PROTOCOL } from '../src/net/protocol';
import { isKey, isPeriod, playerId } from '../src/net/ranking';
import type { Env } from './env';
import { googleAccount } from './google';

export { GameRoom } from './GameRoom';
export { Ranking } from './Ranking';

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

/** Ranking e login. `eu` é a identidade pública de quem pergunta, para destacar a linha dela. */
async function api(request: Request, url: URL, env: Env): Promise<Response> {
  const origin = request.headers.get('Origin');
  if (!allowed(origin, env)) return new Response(null, { status: 403 });
  const headers = { 'Access-Control-Allow-Origin': origin!, Vary: 'Origin', 'Cache-Control': 'no-store' };
  const answer = (status: number) => new Response(null, { status, headers });
  try {
    const ranking = env.RANKING.get(env.RANKING.idFromName('geral'));
    if (request.method === 'GET' && url.pathname === '/ranking') {
      const period = url.searchParams.get('periodo');
      if (!isPeriod(period)) return answer(400);
      const league = await ranking.league(period, url.searchParams.get('eu'));
      return Response.json({ ...league, google: env.GOOGLE_CLIENT_ID }, { headers });
    }
    if (request.method === 'POST' && url.pathname === '/entrar') {
      const text = await request.text();
      if (text.length > 10_000) return answer(413);
      const { key, credential } = login(text);
      const account = key && credential ? await googleAccount(credential, env.GOOGLE_CLIENT_ID) : null;
      if (!key || !account) return answer(401);
      // Só o resumo do número da conta fica guardado: nem nome, nem e-mail.
      await ranking.link(await playerId(key), `google-${await playerId(account)}`);
      return answer(204);
    }
    return answer(404);
  } catch (error) {
    console.error(error);
    return answer(503);
  }
}

function login(text: string): { key?: string; credential?: string } {
  try {
    const { chave, credencial } = JSON.parse(text) as Record<string, unknown>;
    return isKey(chave) && typeof credencial === 'string' ? { key: chave, credential: credencial } : {};
  } catch {
    return {};
  }
}

/** Porta de entrada: confere o pedido e o leva para a primeira sala com vaga. */
export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (request.headers.get('Upgrade') !== 'websocket') {
      return url.pathname === '/' ? Response.json({ ok: true, jogo: 'Sewing.io', protocolo: PROTOCOL }) : api(request, url, env);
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
