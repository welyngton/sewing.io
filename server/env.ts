import type { GameRoom } from './GameRoom';

/** Configuração definida em `wrangler.jsonc`. */
export interface Env {
  ROOMS: DurableObjectNamespace<GameRoom>;
  ORIGINS: string;
  MAX_ROOMS: number;
  PEOPLE_PER_ROOM: number;
  /** Duração de uma rodada. */
  ROUND_MINUTES: number;
}
