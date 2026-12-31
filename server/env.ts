import type { GameRoom } from './GameRoom';
import type { Ranking } from './Ranking';

/** Configuração definida em `wrangler.jsonc`. */
export interface Env {
  ROOMS: DurableObjectNamespace<GameRoom>;
  RANKING: DurableObjectNamespace<Ranking>;
  /** ID do cliente OAuth do Google (é público). Vazio, o login não aparece. */
  GOOGLE_CLIENT_ID: string;
  ORIGINS: string;
  MAX_ROOMS: number;
  PEOPLE_PER_ROOM: number;
  /** Duração de uma rodada. */
  ROUND_MINUTES: number;
}
