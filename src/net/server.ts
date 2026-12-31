/**
 * Endereço do servidor, definido em `.env.production`. Sem ele, o menu mostra só o jogo local.
 * `?servidor=endereco` na página testa outro servidor sem publicar de novo.
 */
export function serverUrl(query: string, built: string | undefined): string | null {
  const raw = (new URLSearchParams(query).get('servidor') || built || '').trim().replace(/\/+$/, '');
  if (!raw) return null;
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null;
  } catch {
    return null;
  }
}

export const server = serverUrl(globalThis.location?.search ?? '', import.meta.env.VITE_SERVER_URL as string | undefined);
