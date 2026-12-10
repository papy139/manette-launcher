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
}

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
