import { TOP, periodKeys, score, type League, type Period, type Row } from '../src/net/ranking';

export type Exec = (query: string, ...values: (string | number)[]) => Record<string, unknown>[];

/** O que uma pessoa fez em uma partida. */
export interface Result { id: string; name: string; cells: number; kills: number; /** Zero para quem saiu antes do fim. */ place: number }

/** Aumente para zerar o ranking de todos na próxima publicação. Jogadores, logins e números crus continuam guardados. */
const SEASON = 1;

/** Resultados e somas por período, em SQLite. Separado do Durable Object para os testes rodarem sem a Cloudflare. */
export class Scores {
  constructor(private readonly exec: Exec, season = SEASON) {
    exec('CREATE TABLE IF NOT EXISTS players (id TEXT PRIMARY KEY, name TEXT NOT NULL) WITHOUT ROWID');
    // Aparelhos em que alguém entrou com uma conta: os pontos deles vão para ela.
    exec('CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, account TEXT NOT NULL) WITHOUT ROWID');
    // Guarda os números crus, por aparelho: se a regra dos pontos mudar, dá para refazer as somas.
    exec(`CREATE TABLE IF NOT EXISTS results (
      at INTEGER NOT NULL, player TEXT NOT NULL, cells INTEGER NOT NULL, kills INTEGER NOT NULL, place INTEGER NOT NULL)`);
    exec(`CREATE TABLE IF NOT EXISTS totals (
      period TEXT NOT NULL, player TEXT NOT NULL, points INTEGER NOT NULL, matches INTEGER NOT NULL,
      PRIMARY KEY (period, player)) WITHOUT ROWID`);
    exec('CREATE INDEX IF NOT EXISTS totals_by_points ON totals (period, points DESC)');
    // Uma linha por temporada, com o começo dela: os números crus anteriores são de outras regras.
    exec('CREATE TABLE IF NOT EXISTS seasons (number INTEGER PRIMARY KEY, at INTEGER NOT NULL)');
    if (Number(exec('SELECT MAX(number) AS last FROM seasons')[0]?.last ?? 0) < season) {
      exec('DELETE FROM totals');
      exec('INSERT INTO seasons VALUES (?, ?)', season, Date.now());
    }
  }

  /** Quem pontua por um aparelho: a conta ligada a ele ou, sem login, o próprio aparelho. */
  private owner(device: string): string {
    return String(this.exec('SELECT account FROM devices WHERE id = ?', device)[0]?.account ?? device);
  }

  /** Liga o aparelho à conta e leva junto os pontos que ele fez como visitante nos períodos em andamento. */
  link(at: number, device: string, account: string): void {
    const visitor = this.owner(device) === device;
    this.exec('INSERT INTO devices VALUES (?, ?) ON CONFLICT DO UPDATE SET account = excluded.account', device, account);
    if (!visitor) return;
    this.exec('INSERT INTO players SELECT ?, name FROM players WHERE id = ? ON CONFLICT DO NOTHING', account, device);
    for (const key of Object.values(periodKeys(at))) {
      this.exec(
        `INSERT INTO totals SELECT period, ?, points, matches FROM totals WHERE period = ? AND player = ?
         ON CONFLICT DO UPDATE SET points = points + excluded.points, matches = matches + excluded.matches`,
        account, key, device,
      );
      this.exec('DELETE FROM totals WHERE period = ? AND player = ?', key, device);
    }
  }

  record(at: number, results: Result[]): void {
    const keys = Object.values(periodKeys(at));
    for (const r of results) {
      // Quem entrou e saiu sem fazer nada não conta como partida.
      if (!score(r.cells, r.kills)) continue;
      const player = this.owner(r.id);
      this.exec('INSERT INTO players VALUES (?, ?) ON CONFLICT DO UPDATE SET name = excluded.name WHERE name <> excluded.name', player, r.name);
      this.exec('INSERT INTO results VALUES (?, ?, ?, ?, ?)', at, r.id, r.cells, r.kills, r.place);
      for (const key of keys) {
        this.exec(
          `INSERT INTO totals VALUES (?, ?, ?, 1)
           ON CONFLICT DO UPDATE SET points = points + excluded.points, matches = matches + 1`,
          key, player, score(r.cells, r.kills),
        );
      }
    }
  }

  league(at: number, period: Period, device: string | null): League {
    const me = device && this.owner(device);
    const key = periodKeys(at)[period];
    const list = this.exec(
      `SELECT player, name, points, matches FROM totals JOIN players ON id = player
       WHERE period = ? ORDER BY points DESC LIMIT ?`, key, TOP);
    const rows: Row[] = [];
    list.forEach((r, i) => {
      const above = rows[i - 1];
      // Empate divide a mesma posição.
      const place = above?.points === r.points ? above.place : i + 1;
      rows.push({ place, name: String(r.name), points: Number(r.points), matches: Number(r.matches), me: r.player === me });
    });
    if (!me || rows.some((r) => r.me)) return { rows, mine: null };
    const [mine] = this.exec(
      `SELECT name, points, matches, (SELECT COUNT(*) FROM totals o WHERE o.period = t.period AND o.points > t.points) AS above
       FROM totals t JOIN players ON id = player WHERE period = ? AND player = ?`, key, me);
    return {
      rows,
      mine: mine
        ? { place: Number(mine.above) + 1, name: String(mine.name), points: Number(mine.points), matches: Number(mine.matches), me: true }
        : null,
    };
  }
}
