import type { Game } from "./types";

export function otherRunning(running: number[], all: Game[], gameId: number): string[] {
  return running
    .filter((id) => id !== gameId)
    .map((id) => all.find((g) => g.id === id)?.name)
    .filter((n): n is string => !!n);
}
