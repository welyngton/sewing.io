import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { googleAccount } from '../server/google';
import { Scores } from '../server/scores';
import { isKey, newKey, periodKeys, playerId, score, TOP } from '../src/net/ranking';
import { ARENA_CELLS } from '../src/sim/World';

function open(db = new DatabaseSync(':memory:'), season?: number): Scores {
  return new Scores((query, ...values) => db.prepare(query).all(...values) as Record<string, unknown>[], season);
}
const result = (id: string, kills: number, name = id) => ({ id, name, cells: 0, kills, place: 1 });
const at = (iso: string) => Date.parse(iso);

describe('ranking', () => {
  it('vira o dia, a semana e o mês à meia-noite de Brasília', () => {
    // 31/12/2026 é quinta-feira.
    expect(periodKeys(at('2027-01-01T02:59:59Z'))).toEqual({ dia: 'd2026-12-31', semana: 's2026-12-28', mes: 'm2026-12' });
    expect(periodKeys(at('2027-01-01T03:00:00Z'))).toEqual({ dia: 'd2027-01-01', semana: 's2026-12-28', mes: 'm2027-01' });
    expect(periodKeys(at('2027-01-04T02:59:59Z')).semana).toBe('s2026-12-28');
    expect(periodKeys(at('2027-01-04T03:00:00Z')).semana).toBe('s2027-01-04');
  });

  it('dá pontos por área e por cortes', () => {
    expect(score(ARENA_CELLS / 100, 0)).toBe(10);
    expect(score(0, 3)).toBe(15);
  });

  it('soma as partidas de cada período e usa o nome mais recente', () => {
    const s = open();
    s.record(at('2026-12-30T15:00:00Z'), [result('a', 4, 'Ana'), result('b', 1)]);
    s.record(at('2026-12-31T15:00:00Z'), [result('a', 1, 'Ana B'), result('b', 2)]);
    const now = at('2026-12-31T16:00:00Z');
    expect(s.league(now, 'dia', 'a').rows).toEqual([
      { place: 1, name: 'b', points: 10, matches: 1, me: false },
      { place: 2, name: 'Ana B', points: 5, matches: 1, me: true },
    ]);
    expect(s.league(now, 'semana', null).rows.map((r) => [r.name, r.points, r.matches])).toEqual([['Ana B', 25, 2], ['b', 15, 2]]);
    expect(s.league(at('2027-02-01T12:00:00Z'), 'mes', 'a')).toEqual({ rows: [], mine: null });
  });

  it('divide a posição nos empates e mostra quem ficou fora dos primeiros', () => {
    const s = open();
    const now = at('2026-12-31T15:00:00Z');
    s.record(now, [...Array.from({ length: TOP + 2 }, (_, i) => result(`p${i}`, i < 2 ? 50 : 40 - i)), result('eu', 1)]);
    const { rows, mine } = s.league(now, 'dia', 'eu');
    expect(rows).toHaveLength(TOP);
    expect(rows.slice(0, 3).map((r) => r.place)).toEqual([1, 1, 3]);
    expect(mine).toMatchObject({ place: TOP + 3, me: true, points: 5 });
  });

  it('leva os pontos do visitante para a conta e junta os aparelhos dela', () => {
    const s = open();
    const now = at('2026-12-31T15:00:00Z');
    s.record(now, [result('celular', 2, 'Ana'), result('pc', 3, 'Aninha')]);
    s.link(now, 'celular', 'conta');
    s.link(now, 'pc', 'conta');
    s.link(now, 'pc', 'conta');
    s.record(now, [result('celular', 1, 'Ana')]);
    for (const period of ['dia', 'semana', 'mes'] as const) {
      expect(s.league(now, period, 'pc').rows).toEqual([{ place: 1, name: 'Ana', points: 30, matches: 3, me: true }]);
    }
  });

  it('zera os pontos uma vez por temporada, sem desfazer os logins', () => {
    const db = new DatabaseSync(':memory:');
    const now = at('2026-12-31T15:00:00Z');
    const old = open(db);
    old.record(now, [result('celular', 2, 'Ana')]);
    old.link(now, 'celular', 'conta');
    // O banco publicado antes da primeira limpeza não tem a tabela das temporadas.
    db.exec('DROP TABLE seasons');
    const fresh = open(db);
    for (const period of ['dia', 'semana', 'mes'] as const) expect(fresh.league(now, period, 'celular')).toEqual({ rows: [], mine: null });
    expect(db.prepare('SELECT COUNT(*) AS n FROM results').get()).toEqual({ n: 1 });
    fresh.record(now, [result('celular', 1, 'Ana')]);
    fresh.link(now, 'pc', 'conta');
    // Religar o servidor na mesma temporada não apaga nada.
    expect(open(db).league(now, 'dia', 'pc').rows).toEqual([{ place: 1, name: 'Ana', points: 5, matches: 1, me: true }]);
    expect(open(db, 2).league(now, 'dia', 'pc').rows).toEqual([]);
  });

  it('só aceita credenciais assinadas pelo Google, para este jogo e dentro da validade', async () => {
    const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) };
    const pair = await crypto.subtle.generateKey(algorithm, true, ['sign', 'verify']);
    const other = await crypto.subtle.generateKey(algorithm, true, ['sign', 'verify']);
    const keys = async () => [{ ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k' }];
    const b64 = (v: string | ArrayBuffer) => Buffer.from(v as string).toString('base64url');
    const good = { iss: 'https://accounts.google.com', aud: 'jogo', exp: 2000, sub: '123' };
    const check = async (claims: object, signer = pair.privateKey, alg = 'RS256') => {
      const text = `${b64(JSON.stringify({ alg, kid: 'k' }))}.${b64(JSON.stringify(claims))}`;
      const signature = await crypto.subtle.sign(algorithm.name, signer, new TextEncoder().encode(text));
      return googleAccount(`${text}.${b64(signature)}`, 'jogo', 1_000_000, keys);
    };
    expect(await check(good)).toBe('123');
    expect(await check({ ...good, aud: 'outro' })).toBeNull();
    expect(await check({ ...good, iss: 'https://exemplo.com' })).toBeNull();
    expect(await check({ ...good, exp: 999 })).toBeNull();
    expect(await check(good, other.privateKey)).toBeNull();
    expect(await check(good, pair.privateKey, 'none')).toBeNull();
    expect(await googleAccount('lixo', 'jogo', 0, keys)).toBeNull();
  });

  it('identifica o aparelho sem expor a chave', async () => {
    const key = newKey();
    expect(isKey(key)).toBe(true);
    const id = await playerId(key);
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(id).not.toBe(key);
  });
});
