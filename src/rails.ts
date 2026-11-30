/**
 * Rangées de l'accueil et filtres de la bibliothèque, en fonctions pures (testées dans rails.test.ts).
 */
import type { Game } from "./types";

export interface Item { game: Game | null; why: string; dice?: true }
export interface Row { title: string; sub: string; items: Item[] }

/** Graine du jour, AAAAMMJJ : le tirage « Pour ce soir » reste le même jusqu'au lendemain. */
export const daySeed = (d: Date): number => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();

/**
 * Générateur pseudo-aléatoire « mulberry32 » : à graine égale, même suite de nombres.
 * (Math.random ne se laisse pas initialiser, d'où ces quelques lignes.)
 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const has = (g: Game, mode: string) => (g.modes ?? "").includes(mode);
const byName = new Intl.Collator("fr", { sensitivity: "base" });

export function buildRows(games: Game[], seed: number): Row[] {
  // Reprendre : jeux déjà joués, le dernier lancé d'abord (date inconnue à la fin), puis le plus joué.
  const resume = games
    .filter((g) => g.playtime > 0)
    .sort((a, b) => (b.lastPlayed ?? -1) - (a.lastPlayed ?? -1) || b.playtime - a.playtime)
    .slice(0, 12)
    .map((game) => ({ game, why: "" }));

  // Pour ce soir : tirage parmi les jeux annotés, sans doublon, chaque carte dit pourquoi elle est là.
  const rand = mulberry32(seed);
  const pool = games.filter((g) => g.pad !== null);
  const taken = new Set<number>();
  const take = (test: (g: Game) => boolean, n: number, why: string): Item[] => {
    const candidates = pool.filter((g) => !taken.has(g.id) && test(g));
    const picks: Item[] = [];
    while (picks.length < n && candidates.length) {
      const [game] = candidates.splice(Math.floor(rand() * candidates.length), 1);
      taken.add(game!.id);
      picks.push({ game: game!, why });
    }
    return picks;
  };
  const tonight = [
    ...take((g) => g.pad === 3 && g.duration !== "I" && g.playtime < 3600, 2, "Pépite oubliée"),
    ...take((g) => has(g, "L"), 2, "À deux sur le canapé"),
    ...take((g) => g.duration === "C", 2, "Une soirée suffit"),
    ...take((g) => has(g, "O"), 1, "En ligne avec les potes"),
    ...take((g) => g.duration === "L", 1, "Grosse aventure"),
  ];
  if (tonight.length) tonight.push({ game: null, why: "Le dé a choisi", dice: true });

  // Nouvel utilisateur (aucun temps de jeu connu) : on montre au moins ses jeux installés.
  const installed = resume.length ? [] : games
    .filter((g) => g.installed)
    .sort((a, b) => byName.compare(a.name, b.name))
    .map((game) => ({ game, why: "" }));

  return [
    { title: "Reprendre", sub: "Le dernier lancé d'abord", items: resume },
    { title: "Installés", sub: "Prêts à lancer", items: installed },
    { title: "Pour ce soir", sub: "Tirage du jour", items: tonight },
  ].filter((r) => r.items.length);
}

/** Filtres de la bibliothèque, dans l'ordre d'affichage. « Ma collection » est celui par défaut. */
export const FILTERS: { label: string; test: (g: Game) => boolean }[] = [
  { label: "Ma collection", test: (g) => g.playtime > 0 || g.installed || g.pad !== null },
  { label: "Installés", test: (g) => g.installed },
  { label: "Fait pour la manette", test: (g) => g.pad === 3 },
  { label: "Coop canapé", test: (g) => has(g, "L") },
  { label: "En ligne", test: (g) => has(g, "O") },
  { label: "Une soirée", test: (g) => g.duration === "C" },
  { label: "Grosses aventures", test: (g) => g.duration === "L" },
  { label: "Jamais lancés", test: (g) => g.pad !== null && g.playtime === 0 },
  { label: "Tout", test: () => true },
];

/** Jeux d'un filtre, triés par nom (sans tenir compte des accents ni de la casse). */
export function libraryList(games: Game[], filter: number): Game[] {
  const test = FILTERS[filter]?.test ?? (() => true);
  return games.filter(test).sort((a, b) => byName.compare(a.name, b.name));
}
