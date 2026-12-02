import { useStore } from "./store";
import { goldens } from "./rails";
import type { Game } from "./types";

let pool: Game[] | null = null;

export function rollDice(from?: Game[]): void {
  const s = useStore.getState();
  if (from) pool = from;
  const list = pool?.length ? pool : s.games;
  if (s.wheel || !list.length) return;
  const pick = () => list[Math.floor(Math.random() * list.length)]!;
  const win = 90 + Math.floor(Math.random() * 10);
  const strip = Array.from({ length: win + 6 }, pick);
  const gold = goldens(list, s.allGames);
  const golden = gold.length > 0 && Math.random() < 1 / 6;
  if (golden) strip[win] = gold[Math.floor(Math.random() * gold.length)]!;
  const teasers = gold.length ? [12, 31, 47, 63, 78, win + 3].map((i) => i + Math.floor(Math.random() * 5)).filter((i) => i < strip.length && i !== win) : [];
  for (const i of teasers) strip[i] = gold[Math.floor(Math.random() * gold.length)]!;
  s.setWheel({ strip, win, total: list.length, gold: golden ? [...teasers, win] : teasers, golden });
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
