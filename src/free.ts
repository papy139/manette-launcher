import { normName } from "./rails";
import type { FreeGame } from "./types";

const EDITION = /deluxe|ultimate|gold|complete|standard|definitive|legendary|premium|goty|edition|jeudelannee|gameoftheyear/g;

export const freeCore = (title: string): string => normName(title).replace(EDITION, "");

export const freeLive = (f: Pick<FreeGame, "from" | "until" | "now">, at = Date.now()): boolean => {
  const from = Date.parse(f.from);
  const until = Date.parse(f.until);
  if (!Number.isFinite(from) || !Number.isFinite(until)) return f.now;
  return at >= from && at < until;
};

export function dedupeFree(list: FreeGame[], at = Date.now()): FreeGame[] {
  const score = (f: FreeGame) => (freeLive(f, at) ? 8 : 0) + (f.owned ? 4 : 0) + (f.dlc ? 0 : 2) + (f.tall || f.wide ? 1 : 0);
  const best = new Map<string, FreeGame>();
  for (const f of list) {
    const key = freeCore(f.title) || normName(f.title);
    const prev = best.get(key);
    if (!prev) {
      best.set(key, f);
      continue;
    }
    const win = score(f) > score(prev) ? f : prev;
    const lose = win === f ? prev : f;
    best.set(key, { ...win, owned: win.owned || lose.owned, baseOwned: win.baseOwned || lose.baseOwned });
  }
  return [...best.values()];
}
