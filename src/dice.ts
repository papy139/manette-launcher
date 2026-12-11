import { track } from "./telemetry";
import { isSpacewar } from "./spacewar";
import { useStore } from "./store";
import { FILTERS, goldens, MOODS, NEVER } from "./rails";
import type { Game } from "./types";

export const POOLS: { label: string; test: (g: Game) => boolean }[] = [
  { label: "Tout", test: () => true },
  { label: "Ma collection", test: FILTERS[0]!.test },
  { label: "Installés", test: (g) => g.installed },
  { label: "Favoris", test: (g) => g.favorite },
  { label: "Jamais lancés", test: NEVER },
];
export const WANTS = MOODS.filter((m) => m.test !== NEVER);

export function randomList(games: Game[], poolIdx: number, moodIdx: number): Game[] {
  const pool = POOLS[poolIdx]?.test ?? (() => true),
    want = WANTS[moodIdx]?.test ?? (() => true);
  return games.filter((g) => !isSpacewar(g) && pool(g) && want(g));
}

export function rollDice(): void {
  const s = useStore.getState();
  const list = randomList(s.games, s.settings.randPool, s.settings.randMood);
  if (s.wheel || !list.length) return;
  // Compté seulement quand un tirage a réellement lieu (roulette libre et jeux disponibles).
  track("action", "dice");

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
  s.setOpt({ randHistory: [g.id, ...s.settings.randHistory.filter((id) => id !== g.id)].slice(0, 8) });
  s.openPage(g.id, s.screen === "page" ? s.from : s.screen, true);
}
