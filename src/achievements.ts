import { invoke } from "@tauri-apps/api/core";
import { locale } from "./i18n";
import type { AchGame, AchItem } from "./types";

// Cache mémoire par appid : la fiche est rouverte souvent, l'appel backend est lent.
const cache = new Map<string, Promise<AchGame | null>>();

export function loadAchievements(appid: string | null): Promise<AchGame | null> {
  if (!appid) return Promise.resolve(null);
  let p = cache.get(appid);
  if (!p) {
    p = invoke<AchGame | null>("ach_game", { appid })
      .then((a) => {
        // Un jeu pas encore synchronisé (null) sera redemandé : la synchro peut arriver après.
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

// Vérifie l'âge de la synchro puis la lance en tâche de fond (jusqu'à une minute).
export function syncAchievements(): Promise<void> {
  return invoke<boolean>("ach_stale")
    .then((stale) => (stale ? invoke<number>("ach_sync") : 0))
    .then((n) => {
      if (n) cache.clear();
    })
    .catch(() => {});
}

// Pourcentage arrondi et borné : 0 quand le jeu n'a aucun succès (profil privé).
export const achPct = (unlocked: number, total: number): number => (total > 0 ? Math.min(100, Math.max(0, Math.round((unlocked / total) * 100))) : 0);

// Un succès caché reste masqué tant qu'il est verrouillé.
export const achMasked = (it: AchItem): boolean => it.at === null && (it.hidden === true || it.hidden === 1);

// Icône grise pour un succès verrouillé, colorée une fois débloqué.
export const achIcon = (it: AchItem): string => (it.at === null ? it.gray : it.icon);

const done = (it: AchItem): it is AchItem & { at: number } => it.at !== null;

// Derniers succès débloqués, du plus récent au plus ancien.
export const achRecent = (items: AchItem[], n = 3): AchItem[] =>
  items
    .filter(done)
    .sort((a, b) => b.at - a.at || a.api.localeCompare(b.api))
    .slice(0, n);

// « 12 déc. 2026 » : même format localisé que le reste de l'interface.
export const achDate = (at: number): string => new Date(at * 1000).toLocaleDateString(locale(), { day: "numeric", month: "short", year: "numeric" });
