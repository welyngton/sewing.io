import type { Player, World } from './World';

/** O que uma pessoa acumulou nas vidas anteriores da mesma rodada. */
export interface Totals { best: number; kills: number }

/** Uma linha da classificação final de uma rodada. */
export interface Standing {
  readonly player: Player;
  readonly name: string;
  readonly human: boolean;
  /** Tecido no instante em que o tempo acabou: é o que decide a posição. */
  readonly cells: number;
  /** Maior tecido e total de cortes na rodada inteira, somando todas as vidas. */
  readonly best: number;
  readonly kills: number;
}

/**
 * Classificação de quem está na sala quando o tempo acaba, do primeiro ao último.
 * Ganha quem tem mais tecido nesse instante; no empate (por exemplo, entre quem está fora), a maior área da rodada.
 */
export function standings(world: World, totals: ReadonlyMap<Player, Totals>): Standing[] {
  return world.players
    .filter((p) => p.alive || p.human)
    .map((player) => {
      const before = totals.get(player);
      return {
        player,
        name: player.name,
        human: player.human,
        cells: player.cells,
        best: Math.max(before?.best ?? 0, player.bestCells),
        kills: (before?.kills ?? 0) + player.kills,
      };
    })
    .sort((a, b) => b.cells - a.cells || b.best - a.best);
}
