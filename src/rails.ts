import type { Game } from "./types";

export interface Item { game: Game | null; why: string; dice?: true }
export interface Row { title: string; sub: string; items: Item[] }

export const daySeed = (d: Date): number => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();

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
  const resume = games
    .filter((g) => g.playtime > 0)
    .sort((a, b) => (b.lastPlayed ?? -1) - (a.lastPlayed ?? -1) || b.playtime - a.playtime)
    .slice(0, 12)
    .map((game) => ({ game, why: "" }));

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

export const knownTime = (g: Game): boolean => g.playtime > 0 || g.stores.split(",").includes("Steam");

export const FILTERS: { label: string; test: (g: Game) => boolean }[] = [
  { label: "Ma collection", test: (g) => g.playtime > 0 || g.installed || g.pad !== null },
  { label: "Installés", test: (g) => g.installed },
  { label: "Tout", test: () => true },
];

export const MOODS: { label: string; test: (g: Game) => boolean }[] = [
  { label: "Tout", test: () => true },
  { label: "Manette", test: (g) => g.pad === 3 },
  { label: "Coop canapé", test: (g) => has(g, "L") },
  { label: "En ligne", test: (g) => has(g, "O") },
  { label: "Une soirée", test: (g) => g.duration === "C" },
  { label: "Grosse aventure", test: (g) => g.duration === "L" },
  { label: "Jamais lancé", test: (g) => g.playtime === 0 && !g.lastPlayed && knownTime(g) },
];

const name = (a: Game, b: Game) => byName.compare(a.name, b.name);
export const SORTS: { label: string; cmp: (a: Game, b: Game) => number }[] = [
  { label: "A → Z", cmp: name },
  { label: "Dernière partie", cmp: (a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0) || b.playtime - a.playtime || name(a, b) },
  { label: "Temps de jeu", cmp: (a, b) => b.playtime - a.playtime || name(a, b) },
  { label: "Installés d'abord", cmp: (a, b) => Number(b.installed) - Number(a.installed) || name(a, b) },
];
const on = (g: Game, store: string) => g.stores.split(",").includes(store);
export const PLATFORMS: { label: string; test: (g: Game) => boolean }[] = [
  { label: "Toutes", test: () => true },
  { label: "Steam", test: (g) => on(g, "Steam") || on(g, "Steam Shortcuts") },
  { label: "Epic", test: (g) => on(g, "Epic") },
  { label: "Autres", test: (g) => !on(g, "Steam") && !on(g, "Steam Shortcuts") && !on(g, "Epic") },
];

export function libraryList(games: Game[], filter: number, sort = 0, platform = 0, mood = 0): Game[] {
  const test = FILTERS[filter]?.test ?? (() => true);
  const plat = PLATFORMS[platform]?.test ?? (() => true);
  const want = MOODS[mood]?.test ?? (() => true);
  return games.filter((g) => test(g) && plat(g) && want(g)).sort(SORTS[sort]?.cmp ?? name);
}
