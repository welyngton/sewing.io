import { ARENA_CELLS } from '../sim/World';

export const PERIODS = ['dia', 'semana', 'mes'] as const;
export type Period = (typeof PERIODS)[number];
export const TOP = 20;

/** Pontos por 1% do bastidor e por corte. Se mudar, o ranking só usa a regra nova nas partidas seguintes. */
const PER_PERCENT = 10;
const PER_KILL = 5;

export function score(cells: number, kills: number): number {
  return Math.round((cells / ARENA_CELLS) * 100 * PER_PERCENT) + kills * PER_KILL;
}

export interface Row { place: number; name: string; points: number; matches: number; me: boolean }
/** `mine` só vem quando a pessoa pontuou e ficou fora dos primeiros. */
export interface League { rows: Row[]; mine: Row | null }
/** Resposta do servidor: o ranking e o ID do cliente do Google, vazio se o login estiver desligado. */
export interface LeagueAnswer extends League { google: string }

/** Brasília está sempre 3 horas atrás de UTC, sem horário de verão. */
const BRASILIA = -3 * 3_600_000;
const DAY = 86_400_000;

/** Identifica o dia, a semana (que começa na segunda) e o mês de um instante, no horário de Brasília. */
export function periodKeys(at: number): Record<Period, string> {
  const local = at + BRASILIA;
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const sinceMonday = (new Date(local).getUTCDay() + 6) % 7;
  return { dia: `d${day(local)}`, semana: `s${day(local - sinceMonday * DAY)}`, mes: `m${day(local).slice(0, 7)}` };
}

export function isPeriod(value: unknown): value is Period {
  return PERIODS.includes(value as Period);
}

/** Chave secreta do aparelho: 32 dígitos hexadecimais. */
export function isKey(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{32}$/.test(value);
}

/** Identidade pública de uma chave: dá para consultar o ranking com ela, mas não pontuar no lugar da pessoa. */
export async function playerId(key: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return [...new Uint8Array(hash, 0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function newKey(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
