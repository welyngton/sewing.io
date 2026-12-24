/** Lado do mapa, em células. A arena é o disco inscrito (um bastidor de bordado). */
export const GRID = 800;
/** Tamanho de uma célula, em unidades do mundo. */
export const CELL = 24;
export const WORLD = GRID * CELL;
export const CENTER = WORLD / 2;
/** Raio da arena, em unidades do mundo. */
export const ARENA_R = (GRID / 2 - 4) * CELL;
/** Total de competidores na arena, contando o jogador. */
export const PLAYERS = 80;
export const PICKUPS = 110;
