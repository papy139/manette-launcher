import { getLang, t } from "./i18n";
import type { Game } from "./types";
import { isSpacewar } from "./spacewar";

export const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
export const REVIEW: Record<number, string> = {
  9: "Extrêmement positif",
  8: "Très positif",
  7: "Positif",
  6: "Plutôt positif",
  5: "Moyen",
  4: "Plutôt négatif",
  3: "Négatif",
  2: "Très négatif",
  1: "Extrêmement négatif",
};

export interface Item {
  game: Game | null;
  why: string;
  tag?: "ok" | "dim";
}
export interface Row {
  id: string;
  title: string;
  sub: string;
  items: Item[];
  more?: boolean;
}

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
const padReady = (g: Game) => padLevel(g) === 3;
// Texte de tags replié, calculé une fois par objet de jeu (les listes sont recréées à chaque
// chargement, d'où la WeakMap : aucune fuite et aucun recalcul pendant les compteurs de filtres).
const tagText = new WeakMap<Game, string>();
const tagTextOf = (g: Game): string => {
  let t = tagText.get(g);
  if (t === undefined) {
    t = fold(`${g.steamTags},${g.tags},${g.genre ?? ""}`);
    tagText.set(g, t);
  }
  return t;
};
const tag = (re: RegExp) => (g: Game) => re.test(tagTextOf(g));
const byName = new Intl.Collator("fr", { sensitivity: "base" });

const DAY = 86400;
export const isNew = (g: Game, now = Date.now() / 1000): boolean => !!g.recent && now - g.recent < 14 * DAY;

function rating(g: Game): number {
  if (!g.revCount || g.revPct === null) return -1;
  const n = g.revCount,
    p = g.revPct / 100,
    z = 1.96;
  return (p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / (1 + (z * z) / n);
}

const ADULT_NAME = /hentai|nsfw|porn|\berotic|\beroge|\becchi|\blewd\b|\bxxx\b|\badult\b|\bnude|\bnaked\b|\bsex/;

export const isAdult = (g: Game): boolean => {
  if (g.descriptors) return /\b[34]\b/.test(g.descriptors);
  if (/nudit|sexuel|nsfw|hentai|erotique/.test(fold(g.steamTags || g.tags))) return true;
  // Un jeu trouvé sur le disque ou ajouté à la main n'a pas de métadonnées : son nom suffit.
  return ADULT_NAME.test(fold(g.name));
};

const GENRES: Record<string, string> = {
  "Monde ouvert": "Open World",
  RPG: "RPG",
  "RPG japonais": "JRPG",
  "Action et RPG": "Action RPG",
  "RPG classique": "CRPG",
  "RPG tactique": "Tactical RPG",
  "RPG de stratégie": "Strategy RPG",
  "RPG en groupe": "Party-Based RPG",
  "Stratégie en temps réel": "RTS",
  "Stratégie au tour par tour": "Turn-Based Strategy",
  "Stratégie complexe": "Grand Strategy",
  "4X": "4X",
  "Tactique au tour par tour": "Turn-Based Tactics",
  "Tactique en temps réel": "Real-Time Tactics",
  Course: "Racing",
  Sport: "Sports",
  Football: "Football",
  Pêche: "Fishing",
  "Casse-tête": "Puzzle",
  Plateforme: "Platformer",
  "Casse-tête et plateforme": "Puzzle Platformer",
  Metroidvania: "Metroidvania",
  "De type Souls": "Souls-like",
  Roguelike: "Roguelike",
  Roguelite: "Roguelite",
  "Action et roguelike": "Action Roguelike",
  FPS: "FPS",
  "Tir à la 3ᵉ personne": "Third-Person Shooter",
  "Tir avec héros et héroïnes": "Hero Shooter",
  "Tir et extraction": "Extraction Shooter",
  "Tir avec butin": "Looter Shooter",
  "Tir en arène": "Arena Shooter",
  "Tir à deux joysticks": "Twin Stick Shooter",
  "Shoot 'Em Up": "Shoot 'Em Up",
  "Bullet Hell": "Bullet Hell",
  Combat: "Fighting",
  "Beat Them All": "Beat 'em up",
  "Hack 'n' Slash": "Hack and Slash",
  Horreur: "Horror",
  "Horreur et survie": "Survival Horror",
  "Horreur psychologique": "Psychological Horror",
  Survie: "Survival",
  "Survie et fabrication en monde ouvert": "Survival Craft",
  "Roman graphique": "Visual Novel",
  "Fiction interactive": "Interactive Fiction",
  "Jeu de cartes": "Card Game",
  "Construction de decks": "Deckbuilding",
  "Cartes à échanger": "Trading Card Game",
  "Jeu de société": "Board Game",
  "Construction de villes": "City Builder",
  "Construction de bases": "Base Building",
  "Simulation de ferme": "Farming Sim",
  "Simulation de colonies": "Colony Sim",
  "Simulation de vie": "Life Sim",
  "Simulation automobile": "Driving Sim",
  "Simulation de vol spatial": "Space Sim",
  "Simulation de rencontres": "Dating Sim",
  "Simulation divine": "God Game",
  "Simulation immersive": "Immersive Sim",
  Gestion: "Management",
  Automatisation: "Automation",
  Rythme: "Rhythm",
  "Pointer et cliquer": "Point & Click",
  "Simulation de marche": "Walking Simulator",
  Infiltration: "Stealth",
  "Battle Royale": "Battle Royale",
  MOBA: "MOBA",
  MMORPG: "MMORPG",
  "Défense de tours": "Tower Defense",
  "En groupe": "Party Game",
  "Déduction en groupe": "Social Deduction",
  "Bac à sable": "Sandbox",
  "Dungeon Crawler": "Dungeon Crawler",
  "Objets cachés": "Hidden Object",
  Détective: "Detective",
  "Match 3": "Match 3",
  "Incrémental passif": "Idle",
  Clicker: "Clicker",
  Conduite: "Driving",
};
const BROAD: Record<string, string> = {
  "Action et aventure": "Action-Adventure",
  Action: "Action",
  Aventure: "Adventure",
  Tir: "Shooter",
  Stratégie: "Strategy",
  Simulation: "Simulation",
  Arcade: "Arcade",
  Casual: "Casual",
  Famille: "Family",
  Éducatif: "Educational",
};
const ENDLESS = new Set([
  "Compétitif",
  "Massivement multijoueur",
  "MMORPG",
  "MOBA",
  "Battle Royale",
  "Roguelike",
  "Roguelite",
  "Action et roguelike",
  "Bac à sable",
  "Survie et fabrication en monde ouvert",
  "Construction de villes",
  "Simulation de colonies",
  "Automatisation",
  "Incrémental passif",
  "Clicker",
  "Cartes à échanger",
  "Tir avec héros et héroïnes",
  "Tir et extraction",
  "Gestion",
  "Simulation de ferme",
  "Sport",
  "Course",
  "Combat",
  "Football",
  "En groupe",
  "Simulation de vie",
  "JcJ",
  "Survie",
  "Construction de bases",
  "Stratégie complexe",
  "4X",
  "Arcade",
  "Jeu de cartes",
  "Free-to-play",
  "Avions",
  "Simulation automobile",
  "Simulation de vol spatial",
]);
const RPG = new Set(["RPG", "RPG japonais", "Action et RPG", "RPG classique", "RPG en groupe", "RPG tactique", "RPG de stratégie"]);
const SHORT = new Set(["Court", "Simulation de marche", "Fiction interactive"]);
const MID = new Set([
  "Scénario riche",
  "Metroidvania",
  "De type Souls",
  "FPS",
  "Tir à la 3ᵉ personne",
  "Infiltration",
  "Horreur et survie",
  "Hack 'n' Slash",
  "Casse-tête et plateforme",
]);

const SOFTWARE = new Set([
  "Utilitaires",
  "Logiciel",
  "Test de performance",
  "Animation et modélisation",
  "Production audio",
  "Conception et illustration",
  "Développement de jeux",
  "Retouche photo",
  "Logiciel d'apprentissage",
  "Production vidéo",
]);
const software = (tags: string[]) => tags.some((x) => SOFTWARE.has(x));

function steamGenre(tags: string[]): string | null {
  if (software(tags)) return null;
  return tags.slice(0, 8).find((x) => x in GENRES) ?? tags.find((x) => x in BROAD) ?? null;
}

function guessDuration(tags: string[], modes: string): Game["duration"] {
  if ((modes && !modes.includes("S")) || software(tags) || tags.some((x) => ENDLESS.has(x))) return null;
  if (tags.slice(0, 3).includes("Multijoueur") && !tags.includes("Scénario riche")) return null;
  if (tags.some((x) => SHORT.has(x))) return "C";
  const story = tags.some((x) => RPG.has(x) || x === "Scénario riche" || x === "Aventure" || x === "Action et aventure");
  if ((tags.includes("Monde ouvert") && story) || tags.includes("RPG japonais") || tags.includes("RPG classique")) return "L";
  return tags.some((x) => MID.has(x) || RPG.has(x)) ? "M" : null;
}

/** Spacewar (appid 480) : banc d'essai Steamworks, traité comme un jeu à part. */
const derivedCache = new Map<number, [string, Pick<Game, "genre" | "modes" | "duration" | "durGuess">]>();
const derivedSig = (g: Game) => `${g.name}|${g.steamTags}|${g.steamModes}|${g.storeGenre}|${g.genre}|${g.modes}|${g.duration}|${g.durGuess}`;
export function complete(g: Game): Game {
  if (isSpacewar(g)) g = { ...g, name: "Spacewar!" };
  if (g.genre && g.modes && g.duration) return g;
  const sig = derivedSig(g);
  let hit = derivedCache.get(g.id);
  if (!hit || hit[0] !== sig) {
    const tags = g.steamTags ? g.steamTags.split(",") : [];
    const duration = g.duration ?? guessDuration(tags, g.steamModes);
    const derived = {
      genre: g.genre ?? steamGenre(tags) ?? g.storeGenre ?? null,
      modes: g.modes ?? (g.steamModes || null),
      duration,
      durGuess: g.durGuess ?? (!g.duration && !!duration),
    };
    hit = [sig, derived];
    derivedCache.set(g.id, hit);
  }
  const d = hit[1];
  // Identité conservée quand le jeu porte déjà les champs calculés : les cartes ne sont pas re-rendues.
  if (g.genre === d.genre && g.modes === d.modes && g.duration === d.duration && g.durGuess === d.durGuess) return g;
  return { ...g, ...d };
}

export const genreLabel = (genre: string): string => (getLang() === "en" ? (GENRES[genre] ?? BROAD[genre] ?? genre) : genre);

export const knownTime = (g: Game): boolean => g.playtime > 0 || g.stores.split(",").includes("Steam");

export function buildRows(games: Game[], seed: number, now = Date.now() / 1000, roll = 0): Row[] {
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

  const pool = games.filter((g) => g.playtime === 0 && (g.revScore ?? 0) >= 8 && (g.revCount ?? 0) >= 500).sort((a, b) => rating(b) - rating(a));
  const pick = mulberry32(seed + roll * 7919);
  const gems = (
    roll
      ? pool
          .map((g) => [pick(), g] as const)
          .sort((a, b) => a[0] - b[0])
          .map(([, g]) => g)
      : pool
  )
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
  const top = games
    .filter((g) => g.playtime >= 5 * 3600)
    .sort((a, b) => b.playtime - a.playtime)
    .slice(0, 15)
    .map((g) => g.id);
  const tonight = [
    ...take(
      (g) => g.favorite && since(g) > 14 * DAY,
      1,
      () => t("Un de tes favoris"),
    ),
    ...take(
      (g) => g.installed && g.playtime === 0 && knownTime(g),
      2,
      () => t("Installé, jamais lancé"),
    ),
    ...take(
      (g) => g.playtime >= 2 * 3600 && since(g) > 90 * DAY && since(g) < Infinity,
      2,
      (g) => idleLabel(Math.max(3, Math.round(since(g) / (30 * DAY)))),
    ),
    ...take(
      (g) => top.includes(g.id) && since(g) > 7 * DAY,
      1,
      () => t("Valeur sûre"),
    ),
    ...take(
      (g) => padReady(g) && g.duration !== "I",
      1,
      () => t("Mieux à la manette"),
    ),
    ...take(
      (g) => has(g, "L"),
      1,
      () => t("À deux sur le canapé"),
    ),
    ...take(
      (g) => g.duration === "C",
      1,
      () => t("Une soirée suffit"),
    ),
  ];

  const installed = resume.length
    ? []
    : games
        .filter((g) => g.installed)
        .sort((a, b) => byName.compare(a.name, b.name))
        .slice(0, 30)
        .map((game) => ({ game, why: "" }));

  return [
    { id: "resume", title: "Reprendre", sub: "Le dernier lancé d'abord", items: resume },
    { id: "recent", title: "Ajoutés récemment", sub: "Achetés ou installés ces deux dernières semaines", items: recent },
    { id: "installed", title: "Installés", sub: "Prêts à lancer", items: installed },
    { id: "tonight", title: "Pour ce soir", sub: "Des idées choisies pour toi aujourd'hui", items: tonight },
    { id: "gems", title: "Pépites", sub: "Très bien notés par les joueurs, jamais lancés", items: gems, more: pool.length > 12 },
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
const known = (n: number | null | undefined) => (n ? n : null);
export const SORTS: { label: string; desc: boolean; key: ((g: Game) => number | null) | null }[] = [
  { label: "Nom", desc: false, key: null },
  { label: "Dernière partie", desc: true, key: (g) => known(g.lastPlayed) },
  { label: "Temps de jeu", desc: true, key: (g) => known(g.playtime) },
  { label: "Note des joueurs", desc: true, key: (g) => (rating(g) < 0 ? null : rating(g)) },
  { label: "Taille", desc: true, key: (g) => known(g.size ?? g.estSize) },
  { label: "Date d'ajout", desc: true, key: (g) => known(g.recent) },
  { label: "Installés d'abord", desc: true, key: (g) => Number(g.installed) },
];
const sorter = (sort: number, desc: boolean) => {
  const key = SORTS[sort]?.key,
    dir = desc ? -1 : 1;
  if (!key) return (a: Game, b: Game) => dir * name(a, b);
  return (a: Game, b: Game) => {
    const x = key(a),
      y = key(b);
    return x === null || y === null ? Number(x === null) - Number(y === null) || name(a, b) : dir * (x - y) || name(a, b);
  };
};

const storesOf = (g: Game) => g.stores.split(",").filter(Boolean);
export const storeCounts = (games: Game[]): [string, number][] => {
  const n = new Map<string, number>();
  for (const g of games) for (const s of new Set(storesOf(g))) n.set(s, (n.get(s) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || byName.compare(a[0], b[0]));
};

export const PADS: { label: string; test: (g: Game) => boolean }[] = [
  { label: "Tout", test: () => true },
  { label: "Mieux à la manette", test: padReady },
  { label: "Jouable à la manette", test: (g) => (padLevel(g) ?? -1) >= 1 },
  { label: "Plutôt clavier-souris", test: (g) => padLevel(g) === 0 },
];

export const KINDS: { label: string; test: (g: Game) => boolean }[] = [
  ["Action", /\baction\b/],
  ["Aventure", /aventure|adventure/],
  ["RPG", /\brpg\b|jeu de role|role-playing/],
  ["Tir", /\bfps\b|\btir\b|shooter|shoot 'em up|bullet hell/],
  ["Combat", /\bcombat\b|fighting|beat them all|beat 'em up|hack 'n' slash|hack and slash/],
  ["Plateforme", /plateforme|platformer|metroidvania/],
  ["Course et conduite", /\bcourse\b|racing|conduite|driving|automobile/],
  ["Sport", /\bsport|football|basket|golf|tennis|hockey/],
  ["Stratégie", /strateg|\b4x\b|tactique|tactic|defense de tours|tower defense/],
  ["Simulation", /simulation|\bsim\b/],
  ["Gestion et construction", /gestion|management|construction|city builder|base building|automatisation|automation|colonie|colony/],
  ["Survie", /survie|survival/],
  ["Horreur", /horreur|horror|zombie/],
  ["Réflexion", /casse-tete|reflexion|puzzle|enigme|logique/],
  ["Monde ouvert", /monde ouvert|open world/],
  ["Roguelike", /rogue/],
  ["Bac à sable", /bac a sable|sandbox/],
  ["Narratif", /scenario riche|story rich|roman graphique|visual novel|fiction interactive|choix multiples/],
  ["Cartes et plateau", /cartes|card game|deckbuild|construction de decks|jeu de societe|board game/],
  ["Détente", /detente|relax|cosy|cozy|mignon|cute|familial|family|occasionnel|casual/],
  ["Indé", /independant|indie/],
].map(([label, re]) => ({ label: label as string, test: tag(re as RegExp) }));

export const PLAY_MODES: { label: string; test: (g: Game) => boolean }[] = [
  { label: "Solo", test: (g) => has(g, "S") },
  { label: "Coop en ligne", test: (g) => has(g, "O") || (!g.modes && coop(g)) },
  { label: "Coop canapé", test: (g) => has(g, "L") },
  { label: "Versus en ligne", test: (g) => has(g, "V") },
  { label: "Versus canapé", test: (g) => has(g, "P") },
];

export const LENGTHS: { label: string; test: (g: Game) => boolean }[] = [
  { label: "Tout", test: () => true },
  { label: "Une soirée", test: (g) => g.duration === "C" || short(g) },
  { label: "10 à 30 h", test: (g) => g.duration === "M" },
  { label: "30 h et +", test: (g) => g.duration === "L" },
  { label: "Jamais lancé", test: NEVER },
];

export const countBy = (games: Game[], list: { label: string; test: (g: Game) => boolean }[]): [string, number][] =>
  list.map((k) => [k.label, games.reduce((n, g) => n + Number(k.test(g)), 0)] as [string, number]).filter(([, n]) => n > 0);

export interface LibView {
  sort: number;
  desc: boolean;
  stores: string[];
  kinds: string[];
  modes: string[];
  length: number;
  pad: number;
  mood: number;
}
export function libraryList(
  games: Game[],
  filter: number,
  { sort = 0, desc = false, stores = [], kinds = [], modes = [], length = 0, pad = 0, mood = 0 }: Partial<LibView> = {},
): Game[] {
  const all = (list: { label: string; test: (g: Game) => boolean }[], on: string[]) => list.filter((k) => on.includes(k.label)).map((k) => k.test);
  const tests = [
    FILTERS[filter]?.test,
    stores.length ? (g: Game) => storesOf(g).some((s) => stores.includes(s)) : undefined,
    ...all(KINDS, kinds),
    ...all(PLAY_MODES, modes),
    length ? LENGTHS[length]?.test : undefined,
    pad ? PADS[pad]?.test : undefined,
    mood ? MOODS[mood]?.test : undefined,
  ].filter((f): f is (g: Game) => boolean => !!f);
  return games.filter((g) => tests.every((f) => f(g))).sort(sorter(sort, desc));
}

export const normName = (s: string): string =>
  s
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]/gu, "")
    .toLowerCase();

// Mots du titre repliés, calculés une fois par objet de jeu : la frappe ne re-découpe plus 19 700 noms.
const searchWords = new WeakMap<Game, string[]>();
const wordsOf = (g: Game): string[] => {
  let w = searchWords.get(g);
  if (!w) {
    w = g.name
      .split(/[^\p{L}\p{N}]+/u)
      .map(normName)
      .filter(Boolean);
    searchWords.set(g, w);
  }
  return w;
};

const match = (g: Game, n: string) => {
  if (g.norm === n) return 3;
  if (g.norm.startsWith(n)) return 2;
  return wordsOf(g).some((w) => w.startsWith(n)) ? 1 : 0;
};

export function search(games: Game[], q: string): Game[] {
  const n = normName(q);
  if (!n) return [];
  return games
    .filter((g) => g.norm.includes(n))
    .map((g) => ({ g, m: match(g, n), played: g.playtime > 0 || !!g.lastPlayed }))
    .sort(
      (a, b) =>
        b.m - a.m ||
        Number(b.g.installed) - Number(a.g.installed) ||
        Number(b.played) - Number(a.played) ||
        (b.g.revCount ?? 0) - (a.g.revCount ?? 0) ||
        b.g.playtime - a.g.playtime,
    )
    .slice(0, 10)
    .map((x) => x.g);
}

export const shortPath = (p: string) => {
  const parts = p.split("\\");
  return p.length <= 48 || parts.length <= 4 ? p : [parts[0], parts[1], "…", ...parts.slice(-2)].join("\\");
};

export function goldens(list: Game[], all: Game[], now = Date.now() / 1000): Game[] {
  const fav = new Map<string, number>();
  for (const g of all
    .filter((g) => g.playtime > 0)
    .sort((a, b) => b.playtime - a.playtime)
    .slice(0, 15)) {
    for (const tag of (g.steamTags || g.tags).split(",").slice(0, 4)) {
      const k = tag.trim();
      if (k) fav.set(k, (fav.get(k) ?? 0) + 1);
    }
  }
  const taste = (g: Game) =>
    (g.steamTags || g.tags)
      .split(",")
      .slice(0, 6)
      .reduce((n, tag) => n + (fav.get(tag.trim()) ?? 0), 0);
  return list
    .filter((g) => g.installed && (g.playtime === 0 || (g.lastPlayed ?? 0) < now - 90 * 86400) && rating(g) >= 0.75)
    .map((g) => [rating(g) * 10 + taste(g), g] as const)
    .sort((a, b) => b[0] - a[0])
    .slice(0, 8)
    .map(([, g]) => g);
}

const EN_WORDS = new Set(["the", "and", "you", "your", "with", "of", "is", "to", "for", "are", "this", "it"]);
const FR_WORDS = new Set(["le", "la", "les", "et", "vous", "des", "une", "du", "est", "pour", "dans", "un", "de", "au"]);

export function inLang(s: string, lang: "fr" | "en"): boolean {
  const words = s.toLowerCase().split(/[^a-zà-ÿ]+/);
  const en = words.filter((w) => EN_WORDS.has(w)).length;
  const fr = words.filter((w) => FR_WORDS.has(w)).length;
  return lang === "fr" ? fr >= 1 && fr >= en : en >= 1 && en >= fr;
}

export const idleLabel = (months: number): string =>
  months < 12
    ? t("Pas joué depuis {n} mois", { n: months })
    : months < 24
      ? t("Pas joué depuis 1 an")
      : t("Pas joué depuis {n} ans", { n: Math.floor(months / 12) });
