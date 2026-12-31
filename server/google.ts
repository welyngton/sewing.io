interface Claims { iss?: unknown; aud?: unknown; exp?: unknown; sub?: unknown }
interface GoogleKey extends JsonWebKey { kid?: string }

const KEYS = 'https://www.googleapis.com/oauth2/v3/certs';

/** Chaves públicas do Google. Elas trocam de tempos em tempos; o cabeçalho da resposta diz até quando valem. */
let cached: { keys: GoogleKey[]; until: number } = { keys: [], until: 0 };
async function googleKeys(): Promise<GoogleKey[]> {
  if (Date.now() < cached.until) return cached.keys;
  const answer = await fetch(KEYS);
  if (!answer.ok) throw new Error(`Chaves do Google: ${answer.status}`);
  const age = Number(/max-age=(\d+)/.exec(answer.headers.get('Cache-Control') ?? '')?.[1] ?? 300);
  const { keys } = (await answer.json()) as { keys: GoogleKey[] };
  cached = { keys, until: Date.now() + age * 1000 };
  return keys;
}

function bytes(part: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(part.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
}
const json = (part: string) => JSON.parse(new TextDecoder().decode(bytes(part))) as unknown;

/** Confere a credencial do botão do Google e devolve o número da conta, ou nulo se ela não valer. */
export async function googleAccount(token: string, clientId: string, now = Date.now(), keys = googleKeys): Promise<string | null> {
  const [head, body, signature, extra] = token.split('.');
  if (!clientId || !head || !body || !signature || extra !== undefined) return null;
  let kid: unknown;
  let alg: unknown;
  let claims: Claims;
  let signed: Uint8Array<ArrayBuffer>;
  try {
    ({ kid, alg } = json(head) as { kid?: unknown; alg?: unknown });
    claims = json(body) as Claims;
    signed = bytes(signature);
  } catch {
    return null;
  }
  if (alg !== 'RS256') return null;
  const jwk = (await keys()).find((k) => k.kid === kid);
  if (!jwk) return null;
  const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e }, algorithm, false, ['verify']);
  if (!(await crypto.subtle.verify(algorithm.name, key, signed, new TextEncoder().encode(`${head}.${body}`)))) return null;
  const { iss, aud, exp, sub } = claims;
  if (iss !== 'https://accounts.google.com' && iss !== 'accounts.google.com') return null;
  if (aud !== clientId || typeof exp !== 'number' || exp * 1000 <= now) return null;
  return typeof sub === 'string' && sub ? sub : null;
}
