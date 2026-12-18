import type { Game } from "./types";

export interface GamesPayload {
  v: number;
  keys: string[];
  rows: unknown[][];
}

export function gameFromRow(keys: string[], row: unknown[]): Game {
  const g: Record<string, unknown> = {};
  for (let i = 0; i < keys.length; i++) g[keys[i]!] = row[i];
  return g as unknown as Game;
}

export function gamesFromPayload(payload: GamesPayload | Game[]): Game[] {
  if (Array.isArray(payload)) return payload;
  const { keys, rows } = payload;
  return rows.map((row) => gameFromRow(keys, row));
}
