import { invoke } from "@tauri-apps/api/core";
import { locale } from "./i18n";
import type { AchGame, AchItem } from "./types";

const cache = new Map<string, Promise<AchGame | null>>();

export function loadAchievements(appid: string | null): Promise<AchGame | null> {
  if (!appid) return Promise.resolve(null);
  let p = cache.get(appid);
  if (!p) {
    p = invoke<AchGame | null>("ach_game", { appid })
      .then((a) => {
        if (!a) cache.delete(appid);
        return a;
      })
      .catch(() => {
        cache.delete(appid);
        return null;
      });
    cache.set(appid, p);
  }
  return p;
}

export function syncAchievements(): Promise<void> {
  return invoke<boolean>("ach_stale")
    .then((stale) => (stale ? invoke<number>("ach_sync") : 0))
    .then((n) => {
      if (n) cache.clear();
    })
    .catch(() => {});
}

export const achPct = (unlocked: number, total: number): number => (total > 0 ? Math.min(100, Math.max(0, Math.round((unlocked / total) * 100))) : 0);

export const achMasked = (it: AchItem): boolean => it.at === null && (it.hidden === true || it.hidden === 1);

export const achIcon = (it: AchItem): string => (it.at === null ? it.gray : it.icon);

const done = (it: AchItem): it is AchItem & { at: number } => it.at !== null;

export const achRecent = (items: AchItem[], n = 3): AchItem[] =>
  items
    .filter(done)
    .sort((a, b) => b.at - a.at || a.api.localeCompare(b.api))
    .slice(0, n);

export const achDate = (at: number): string => new Date(at * 1000).toLocaleDateString(locale(), { day: "numeric", month: "short", year: "numeric" });
