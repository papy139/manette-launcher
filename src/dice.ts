import { useStore } from "./store";
import type { Game } from "./types";

export const pickGame = (): Game | null => {
  const all = useStore.getState().games;
  return all[Math.floor(Math.random() * all.length)] ?? null;
};

export function rollDice(): void {
  const s = useStore.getState();
  if (s.wheel || !s.games.length) return;
  const win = 40 + Math.floor(Math.random() * 6);
  s.setWheel({ strip: Array.from({ length: win + 6 }, pickGame) as Game[], win });
}

export function landDice(): void {
  const s = useStore.getState();
  const w = s.wheel;
  if (!w) return;
  const g = w.strip[w.win]!;
  s.setWheel(null);
  s.setDice(g);
  s.openPage(g.id, s.screen === "page" ? s.from : s.screen, true);
}
