export interface LibStats {
  /** Temps cumulé, en secondes. */
  playtime: number;
  played: number;
  launches: number;
  installed: number;
  library: number;
  week: number;
  /** [magasin, secondes] décroissant. */
  stores: [string, number][];
  /** [id, nom, secondes] décroissant. */
  top: [number, string, number][];
  /** Sessions enregistrées et durées. */
  plays: number;
  avg_play: number;
  longest_play: number;
  /** Temps des 7 derniers jours et des 7 précédents. */
  week_seconds: number;
  prev_week_seconds: number;
  /** [jour local AAAA-MM-JJ, secondes] sur 365 jours. */
  days: [string, number][];
}

export const avgSession = (s: LibStats): number => (s.plays > 0 ? Math.round(s.playtime / s.plays) : s.avg_play);

/** Temps par magasin avec son pourcentage du temps total. */
export const storeShares = (stores: [string, number][]): { store: string; time: number; pct: number }[] => {
  const total = stores.reduce((n, [, time]) => n + time, 0);
  if (!total) return [];
  return stores.map(([store, time]) => ({ store, time, pct: Math.round((time / total) * 100) }));
};

/** Part du meilleur jeu, pour dessiner les barres du classement. */
export const topShares = (top: [number, string, number][]): { id: number; name: string; time: number; pct: number }[] => {
  const best = top[0]?.[2] ?? 0;
  if (!best) return [];
  return top.map(([id, name, time]) => ({ id, name, time, pct: Math.max(2, Math.round((time / best) * 100)) }));
};

/** Niveau 0–4 d'activité, pour la chaleur d'une case de calendrier. */
export const heatLevel = (seconds: number): 0 | 1 | 2 | 3 | 4 => {
  if (seconds <= 0) return 0;
  if (seconds < 900) return 1;
  if (seconds < 1800) return 2;
  if (seconds < 3600) return 3;
  return 4;
};

export interface HeatCell {
  date: string;
  seconds: number;
  level: 0 | 1 | 2 | 3 | 4;
  /** Colonne (semaine) et ligne (jour, lundi = 0). */
  col: number;
  row: number;
}

/** Dispose les jours fournis en calendrier de `weeks` semaines, aligné lundi.
 *  `now` est injectable (tests) ; par défaut la date du jour. */
export function heatCells(days: [string, number][], weeks = 52, now = new Date()): HeatCell[] {
  const byDate = new Map(days);
  const cells: HeatCell[] = [];
  const day = 86400000;
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  // Lundi de la dernière semaine.
  const dow = (today.getDay() + 6) % 7;
  const end = new Date(today.getTime() + (6 - dow) * day);
  for (let w = weeks - 1; w >= 0; w--) {
    for (let r = 0; r < 7; r++) {
      const d = new Date(end.getTime() - (w * 7 + (6 - r)) * day);
      if (d > today) continue;
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const seconds = byDate.get(iso) ?? 0;
      cells.push({ date: iso, seconds, level: heatLevel(seconds), col: weeks - 1 - w, row: r });
    }
  }
  return cells;
}

/** Variation du temps par rapport à la semaine précédente (en %), null si pas de passé. */
export const weekTrend = (s: LibStats): number | null => {
  if (!s.prev_week_seconds) return s.week_seconds > 0 ? null : 0;
  return Math.round(((s.week_seconds - s.prev_week_seconds) / s.prev_week_seconds) * 100);
};

/** Compte les valeurs d'une liste séparée par des virgules et renvoie le top. */
export const topValues = (list: string[], limit = 6): { value: string; n: number }[] => {
  const counts = new Map<string, number>();
  for (const raw of list) {
    for (const part of raw.split(",")) {
      const v = part.trim();
      if (!v || v.toUpperCase() === "FREE-TO-PLAY") continue;
      counts.set(v, (counts.get(v) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([value, n]) => ({ value, n }));
};
