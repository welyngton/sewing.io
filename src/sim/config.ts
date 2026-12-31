/** Lado do mapa, em células. A arena é o disco inscrito (um bastidor de bordado). */
export const GRID = 500;
/** Tamanho de uma célula, em unidades do mundo. */
export const CELL = 24;
export const WORLD = GRID * CELL;
export const CENTER = WORLD / 2;
/** Raio da arena, em unidades do mundo. */
export const ARENA_R = (GRID / 2 - 4) * CELL;
/** Total de competidores na arena, no navegador e em cada sala online. Com menos gente, cada um domina uma fatia maior do mapa. */
export const PLAYERS = 30;
export const PICKUPS = 42;
