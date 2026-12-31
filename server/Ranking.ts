import { DurableObject } from 'cloudflare:workers';
import type { League, Period } from '../src/net/ranking';
import type { Env } from './env';
import { Scores, type Result } from './scores';

/** Ranking geral: um só para todas as salas. */
export class Ranking extends DurableObject<Env> {
  private readonly scores: Scores;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.scores = new Scores((query, ...values) => ctx.storage.sql.exec(query, ...values).toArray());
  }

  record(results: Result[]): void {
    this.ctx.storage.transactionSync(() => this.scores.record(Date.now(), results));
  }

  link(device: string, account: string): void {
    this.ctx.storage.transactionSync(() => this.scores.link(Date.now(), device, account));
  }

  league(period: Period, me: string | null): League {
    return this.scores.league(Date.now(), period, me);
  }
}
