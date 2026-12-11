import type { Game } from "./types";

/** Charge utile compacte envoyée par `get_games` : clés une fois, puis lignes positionnelles. */
export interface GamesPayload {
  v: number;
  keys: string[];
  rows: unknown[][];
}

/** Reconstruit un jeu à partir de sa ligne positionnelle. */
export function gameFromRow(keys: string[], row: unknown[]): Game {
  const g: Record<string, unknown> = {};
  for (let i = 0; i < keys.length; i++) g[keys[i]!] = row[i];
  return g as unknown as Game;
}

/** Convertit la charge utile brute en liste de jeux (compatibilité avec l'ancien format objet). */
export function gamesFromPayload(payload: GamesPayload | Game[]): Game[] {
  if (Array.isArray(payload)) return payload;
  const { keys, rows } = payload;
  return rows.map((row) => gameFromRow(keys, row));
}
