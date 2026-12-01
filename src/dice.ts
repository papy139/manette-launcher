import { useStore } from "./store";
import type { Game } from "./types";

let pool: Game[] | null = null;

export function rollDice(from?: Game[]): void {
  const s = useStore.getState();
  if (from) pool = from;
  const list = pool?.length ? pool : s.games;
  if (s.wheel || !list.length) return;
  const pick = () => list[Math.floor(Math.random() * list.length)]!;
  const win = 90 + Math.floor(Math.random() * 10);
  s.setWheel({ strip: Array.from({ length: win + 6 }, pick), win, total: list.length });
}

export function landDice(): void {
  const s = useStore.getState();
  const w = s.wheel;
  if (!w) return;
  const g = w.strip[w.win]!;
  s.setWheel(null);
  s.setDice(g);
  s.setOpt({ randHistory: [g.id, ...s.settings.randHistory.filter((id) => id !== g.id)].slice(0, 8) });
  s.openPage(g.id, s.screen === "page" ? s.from : s.screen, true);
}
