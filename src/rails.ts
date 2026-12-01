import { fold } from "./fx";
import { t } from "./i18n";
import type { Game } from "./types";

export interface Item { game: Game | null; why: string }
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
export const padLevel = (g: Game) => g.controller || (g.pad ?? g.controller);
export const padReady = (g: Game) => padLevel(g) === 3;
const tagText = new WeakMap<Game, string>();
const tag = (re: RegExp) => (g: Game) => {
  let t = tagText.get(g);
  if (t === undefined) { t = fold(`${g.steamTags},${g.tags},${g.genre ?? ""}`); tagText.set(g, t); }
  return re.test(t);
};
const byName = new Intl.Collator("fr", { sensitivity: "base" });

const DAY = 86400;
export const isNew = (g: Game, now = Date.now() / 1000): boolean => !!g.recent && now - g.recent < 14 * DAY;

export function rating(g: Game): number {
  if (!g.revCount || g.revPct === null) return -1;
  const n = g.revCount, p = g.revPct / 100, z = 1.96;
  return (p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / (1 + (z * z) / n);
}

const adultTags = tag(/nudit|sexuel|nsfw|hentai|erotique/);
export const isAdult = (g: Game): boolean => /\b[1-5]\b/.test(g.descriptors ?? "") || adultTags(g);

export const knownTime = (g: Game): boolean => g.playtime > 0 || g.stores.split(",").includes("Steam");

export function buildRows(games: Game[], seed: number, now = Date.now() / 1000): Row[] {
  const resume = games
    .filter((g) => g.playtime > 0)
    .sort((a, b) => (b.lastPlayed ?? -1) - (a.lastPlayed ?? -1) || b.playtime - a.playtime)
    .slice(0, 12)
    .map((game) => ({ game, why: "" }));

  const recent = games
    .filter((g) => isNew(g, now))
    .sort((a, b) => (b.recent ?? 0) - (a.recent ?? 0))
    .slice(0, 12)
    .map((game) => ({ game, why: "" }));

  const gems = games
    .filter((g) => g.playtime === 0 && (g.revScore ?? 0) >= 8 && (g.revCount ?? 0) >= 500)
    .sort((a, b) => rating(b) - rating(a))
    .slice(0, 12)
    .map((game) => ({ game, why: "" }));

  const rand = mulberry32(seed);
  const taken = new Set(resume.slice(0, 3).map((it) => it.game!.id));
  const since = (g: Game) => (g.lastPlayed ? now - g.lastPlayed : Infinity);
  const take = (test: (g: Game) => boolean, n: number, why: (g: Game) => string): Item[] => {
    const candidates = games.filter((g) => !taken.has(g.id) && test(g));
    const picks: Item[] = [];
    while (picks.length < n && candidates.length) {
      const [game] = candidates.splice(Math.floor(rand() * candidates.length), 1);
      taken.add(game!.id);
      picks.push({ game: game!, why: why(game!) });
    }
    return picks;
  };
  const top = games.filter((g) => g.playtime >= 5 * 3600).sort((a, b) => b.playtime - a.playtime).slice(0, 15).map((g) => g.id);
  const tonight = [
    ...take((g) => g.favorite && since(g) > 14 * DAY, 1, () => t("Un de tes favoris")),
    ...take((g) => g.installed && g.playtime === 0 && knownTime(g), 2, () => t("Installé, jamais lancé")),
    ...take((g) => g.playtime >= 2 * 3600 && since(g) > 90 * DAY && since(g) < Infinity, 2, (g) => t("Pas joué depuis {n} mois", { n: Math.max(3, Math.round(since(g) / (30 * DAY))) })),
    ...take((g) => top.includes(g.id) && since(g) > 7 * DAY, 1, () => t("Valeur sûre")),
    ...take((g) => padReady(g) && g.duration !== "I", 1, () => t("Fait pour la manette")),
    ...take((g) => has(g, "L"), 1, () => t("À deux sur le canapé")),
    ...take((g) => g.duration === "C", 1, () => t("Une soirée suffit")),
  ];

  const installed = resume.length ? [] : games
    .filter((g) => g.installed)
    .sort((a, b) => byName.compare(a.name, b.name))
    .map((game) => ({ game, why: "" }));

  return [
    { title: "Reprendre", sub: "Le dernier lancé d'abord", items: resume },
    { title: "Ajoutés récemment", sub: "Achetés ou installés ces deux dernières semaines", items: recent },
    { title: "Installés", sub: "Prêts à lancer", items: installed },
    { title: "Pour ce soir", sub: "Des idées choisies pour toi aujourd'hui", items: tonight },
    { title: "Pépites", sub: "Très bien notés par les joueurs, jamais lancés", items: gems },
  ].filter((r) => r.items.length);
}


export const FILTERS: { label: string; test: (g: Game) => boolean }[] = [
  { label: "Ma collection", test: (g) => g.playtime > 0 || g.installed || g.pad !== null },
  { label: "Installés", test: (g) => g.installed },
  { label: "Tout", test: () => true },
];

export const NEVER = (g: Game) => g.playtime === 0 && !g.lastPlayed && knownTime(g);
const short = tag(/\bcourt\b/);
const coop = tag(/coop|ecran partage|multijoueur local|en local/);
export const MOODS: { label: string; test: (g: Game) => boolean }[] = [
  { label: "Tout", test: () => true },
  { label: "Manette", test: padReady },
  { label: "Horreur", test: tag(/horreur|horror|zombie/) },
  { label: "Action", test: tag(/\baction\b|combat|beat 'em up|hack and slash/) },
  { label: "Tir", test: tag(/\bfps\b|\btir\b|shooter/) },
  { label: "Aventure", test: tag(/aventure|adventure|monde ouvert|open world/) },
  { label: "RPG", test: tag(/\brpg\b|jeu de role/) },
  { label: "Course", test: tag(/\bcourse\b|racing|automobile/) },
  { label: "Stratégie", test: tag(/strateg/) },
  { label: "Coop", test: (g) => has(g, "L") || has(g, "O") || coop(g) },
  { label: "Détente", test: tag(/detente|relax|occasionnel|casual|mignon|familial|cosy|casse-tete|reflexion|puzzle/) },
  { label: "Indé", test: tag(/independant|indie/) },
  { label: "Une soirée", test: (g) => g.duration === "C" || short(g) },
  { label: "Jamais lancé", test: NEVER },
];

const name = (a: Game, b: Game) => byName.compare(a.name, b.name);
export const SORTS: { label: string; cmp: (a: Game, b: Game) => number }[] = [
  { label: "A → Z", cmp: name },
  { label: "Dernière partie", cmp: (a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0) || b.playtime - a.playtime || name(a, b) },
  { label: "Temps de jeu", cmp: (a, b) => b.playtime - a.playtime || name(a, b) },
  { label: "Installés d'abord", cmp: (a, b) => Number(b.installed) - Number(a.installed) || name(a, b) },
  { label: "Mieux notés", cmp: (a, b) => rating(b) - rating(a) || name(a, b) },
  { label: "Plus gros d'abord", cmp: (a, b) => (b.size ?? -1) - (a.size ?? -1) || name(a, b) },
];
const on = (g: Game, store: string) => g.stores.split(",").includes(store);
export const PLATFORMS: { label: string; test: (g: Game) => boolean }[] = [
  { label: "Toutes", test: () => true },
  { label: "Steam", test: (g) => on(g, "Steam") || on(g, "Steam Shortcuts") },
  { label: "Epic", test: (g) => on(g, "Epic") },
  { label: "Autres", test: (g) => !on(g, "Steam") && !on(g, "Steam Shortcuts") && !on(g, "Epic") },
];

export const PADS: { label: string; test: (g: Game) => boolean }[] = [
  { label: "Tout", test: () => true },
  { label: "Fait pour la manette", test: (g) => padLevel(g) === 3 },
  { label: "Bien à la manette", test: (g) => (padLevel(g) ?? -1) >= 2 },
  { label: "Jouable à la manette", test: (g) => (padLevel(g) ?? -1) >= 1 },
  { label: "Plutôt clavier", test: (g) => padLevel(g) === 0 },
];

export function libraryList(games: Game[], filter: number, sort = 0, platform = 0, mood = 0, pad = 0): Game[] {
  const test = FILTERS[filter]?.test ?? (() => true);
  const plat = PLATFORMS[platform]?.test ?? (() => true);
  const want = MOODS[mood]?.test ?? (() => true);
  const hand = PADS[pad]?.test ?? (() => true);
  return games.filter((g) => test(g) && plat(g) && want(g) && hand(g)).sort(SORTS[sort]?.cmp ?? name);
}
