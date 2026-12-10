import type { Game } from "./types";

/** Noms des autres jeux déjà lancés (hors celui qu'on s'apprête à lancer). */
export function otherRunning(running: number[], all: Game[], gameId: number): string[] {
  return running
    .filter((id) => id !== gameId)
    .map((id) => all.find((g) => g.id === id)?.name)
    .filter((n): n is string => !!n);
}
