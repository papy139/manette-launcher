import { describe, expect, test } from "bun:test";
import {
  idleLabel,
  inLang,
  buildRows,
  complete,
  daySeed,
  FILTERS,
  isAdult,
  libraryList,
  shortPath,
  MOODS,
  PADS,
  storeCounts,
  countBy,
  KINDS,
  LENGTHS,
  SORTS,
} from "./rails";
import type { Game } from "./types";

const game = (id: number, over: Partial<Game> = {}): Game => ({
  id,
  name: `Jeu ${id}`,
  norm: `jeu${id}`,
  tags: "",
  pad: null,
  genre: null,
  modes: null,
  duration: null,
  pitch: null,
  stores: "Steam",
  installed: false,
  playtime: 0,
  steamAppId: String(id),
  epicAppName: null,
  lastPlayed: null,
  favorite: false,
  epicTall: null,
  epicWide: null,
  epicDesc: null,
  steamTags: "",
  controller: null,
  ...over,
});
const annotated = Array.from({ length: 40 }, (_, i) =>
  game(i + 1, { pad: 3, modes: ["SL", "SO", "S", "SLO"][i % 4]!, duration: (["C", "M", "L", "I"] as const)[i % 4]! }),
);
const ids = (games: Game[], seed: number) =>
  buildRows(games, seed)
    .find((r) => r.title === "Pour ce soir")!
    .items.map((it) => it.game?.id ?? "dé");

describe("buildRows", () => {
  test("bibliothèque vide : aucune rangée", () => {
    expect(buildRows([], 1)).toEqual([]);
  });

  test("le tirage est le même toute la journée et change le lendemain", () => {
    expect(ids(annotated, 20261130)).toEqual(ids(annotated, 20261130));
    expect(ids(annotated, 20261130)).not.toEqual(ids(annotated, 20261201));
  });

  test("Pour ce soir : sans doublon", () => {
    const row = buildRows(annotated, 20261130).find((r) => r.title === "Pour ce soir")!;
    expect(new Set(row.items.map((it) => it.game!.id)).size).toBe(row.items.length);
    expect(row.items.map((it) => it.why)).toContain("Mieux à la manette");
  });

  test("Pour ce soir marche sans aucune note perso (bibliothèque d'un nouvel utilisateur)", () => {
    const now = 2_000_000_000,
      day = 86400;
    const plain = [
      game(1, { favorite: true, playtime: 7200, lastPlayed: now - 40 * day }),
      game(2, { playtime: 9000, lastPlayed: now - 200 * day }),
      game(3, { installed: true }),
      game(4, { installed: true, stores: "Epic" }),
      ...[5, 6, 7].map((i) => game(i, { playtime: 60, lastPlayed: now - i })),
    ];
    const row = buildRows(plain, 7, now).find((r) => r.title === "Pour ce soir")!;
    expect(row.items.map((it) => [it.game!.id, it.why])).toEqual([
      [1, "Un de tes favoris"],
      [3, "Installé, jamais lancé"],
      [2, "Pas joué depuis 7 mois"],
    ]);
  });

  test("Reprendre : le dernier lancé d'abord, les dates inconnues à la fin, 12 au plus", () => {
    const played = [
      game(1, { playtime: 100, lastPlayed: null }),
      game(2, { playtime: 50, lastPlayed: 1000 }),
      game(3, { playtime: 900, lastPlayed: 3000 }),
      game(4, { playtime: 0, lastPlayed: 5000 }),
      ...Array.from({ length: 15 }, (_, i) => game(10 + i, { playtime: 10 })),
    ];
    const row = buildRows(played, 1).find((r) => r.title === "Reprendre")!;
    expect(row.items.slice(0, 3).map((it) => it.game!.id)).toEqual([3, 2, 1]);
    expect(row.items.length).toBe(12);
    expect(row.items.some((it) => it.game!.id === 4)).toBe(false);
  });

  test("sans aucun jeu joué ni annoté (nouvel utilisateur) : une rangée Installés", () => {
    const fresh = [game(1, { installed: true, name: "Zeta" }), game(2, { installed: true, name: "Alpha" }), game(3)];
    const rows = buildRows(fresh, 1);
    expect(rows.map((r) => r.title)).toEqual(["Installés", "Pour ce soir"]);
    expect(rows[0]!.items.map((it) => it.game!.id)).toEqual([2, 1]);
  });

  test("dès qu'il y a des jeux joués, pas de rangée Installés (Reprendre suffit)", () => {
    const rows = buildRows([game(1, { installed: true, playtime: 60 }), game(2, { installed: true })], 1);
    expect(rows.some((r) => r.title === "Installés")).toBe(false);
  });
});

describe("filtres de la bibliothèque", () => {
  const all = [
    game(1, { name: "Écho" }),
    game(2, { name: "alpha", playtime: 60 }),
    game(3, { name: "Bravo", installed: true }),
    game(4, { name: "Delta", pad: 2 }),
  ];
  test("Ma collection (défaut) exclut un jeu ni joué, ni installé, ni annoté", () => {
    expect(FILTERS[0]!.label).toBe("Ma collection");
    expect(libraryList(all, 0).map((g) => g.id)).toEqual([2, 3, 4]);
  });
  test("Tout garde tout, trié par nom sans tenir compte des accents ni de la casse", () => {
    expect(FILTERS[2]!.label).toBe("Tout");
    expect(libraryList(all, 2).map((g) => g.name)).toEqual(["alpha", "Bravo", "Delta", "Écho"]);
  });
  test("le tri, son ordre et les magasins s'appliquent par-dessus la catégorie", () => {
    const mix = [
      game(1, { name: "A", stores: "Epic", playtime: 10, lastPlayed: 5 }),
      game(2, { name: "B", playtime: 99, lastPlayed: 1 }),
      game(3, { name: "C", stores: "Epic,Ubisoft Connect", installed: true }),
    ];
    const ids = (v: Parameters<typeof libraryList>[2]) => libraryList(mix, 2, v).map((g) => g.id);
    expect(ids({ desc: true })).toEqual([3, 2, 1]);
    expect(ids({ sort: 1, desc: true })).toEqual([1, 2, 3]);
    expect(ids({ sort: 1, desc: false })).toEqual([2, 1, 3]);
    expect(ids({ sort: 2, desc: true })).toEqual([2, 1, 3]);
    expect(ids({ sort: 2, desc: false })).toEqual([1, 2, 3]);
    expect(ids({ stores: ["Steam"] })).toEqual([2]);
    expect(ids({ stores: ["Epic"] })).toEqual([1, 3]);
    expect(ids({ stores: ["Steam", "Ubisoft Connect"] })).toEqual([2, 3]);
    expect(ids({ stores: ["GOG"] })).toEqual([]);
    expect(storeCounts(mix)).toEqual([
      ["Epic", 2],
      ["Steam", 1],
      ["Ubisoft Connect", 1],
    ]);
  });
  test("« Jamais lancé » ne compte que les jeux dont on connaît le temps (Steam)", () => {
    const mix = [game(1, { stores: "Microsoft Store", installed: true }), game(2), game(3, { playtime: 5 })];
    expect(libraryList(mix, 2, { mood: MOODS.findIndex((m) => m.label === "Jamais lancé") }).map((g) => g.id)).toEqual([2]);
  });
  test("« Installés d'abord » remonte les jeux installés sans exclure les autres", () => {
    const sort = SORTS.findIndex((s) => s.label === "Installés d'abord");
    const mix = [
      game(1, { name: "Alpha" }),
      game(2, { name: "Bravo", installed: true }),
      game(3, { name: "Charlie" }),
      game(4, { name: "Delta", installed: true }),
    ];
    expect(libraryList(mix, 2, { sort, desc: true }).map((g) => g.id)).toEqual([2, 4, 1, 3]);
    expect(libraryList(mix, 2, { sort, desc: false }).map((g) => g.id)).toEqual([1, 3, 2, 4]);
    expect(libraryList(mix, 2, { sort, desc: true })).toHaveLength(mix.length);
  });
  test("envies d'après les tags Steam, pour tout le monde", () => {
    const mix = [game(1, { steamTags: "Horreur,Survie" }), game(2, { steamTags: "Course,Sport", controller: 3 }), game(3, { tags: "Horror" })];
    const by = (label: string) => libraryList(mix, 2, { mood: MOODS.findIndex((m) => m.label === label) }).map((g) => g.id);
    expect(by("Horreur")).toEqual([1, 3]);
    expect(by("Course")).toEqual([2]);
    expect(by("Manette")).toEqual([2]);
  });
});

test("daySeed : AAAAMMJJ", () => {
  expect(daySeed(new Date(2026, 10, 30))).toBe(20261130);
});

describe("filtres 0.6", () => {
  test("jeux pour adultes : descripteurs Steam ou tags", () => {
    expect(isAdult(game(1, { descriptors: "5" } as Partial<Game>))).toBe(false);
    expect(isAdult(game(2, { descriptors: "1,2,5", steamTags: "Nudité" } as Partial<Game>))).toBe(false);
    expect(isAdult(game(5, { descriptors: "1,3,4,5" } as Partial<Game>))).toBe(true);
    expect(isAdult(game(6, { descriptors: "4" } as Partial<Game>))).toBe(true);
    expect(isAdult(game(3, { descriptors: "" } as Partial<Game>))).toBe(false);
    expect(isAdult(game(4, { descriptors: "", steamTags: "Nudité,Action" } as Partial<Game>))).toBe(true);
    expect(isAdult(game(7, { descriptors: "", steamTags: "Action", tags: "Action, Hentai" } as Partial<Game>))).toBe(false);
    expect(isAdult(game(8, { descriptors: "", steamTags: "", tags: "Hentai" } as Partial<Game>))).toBe(true);
  });

  test("jeu sans métadonnées (disque ou ajouté à la main) : le nom suffit pour repérer un jeu adulte", () => {
    expect(isAdult(game(10, { name: "Hentai Girl" } as Partial<Game>))).toBe(true);
    expect(isAdult(game(11, { name: "NSFW Simulator" } as Partial<Game>))).toBe(true);
    expect(isAdult(game(12, { name: "Sexplosion" } as Partial<Game>))).toBe(true);
    expect(isAdult(game(13, { name: "Leisure Suit Larry" } as Partial<Game>))).toBe(false);
    expect(isAdult(game(14, { name: "Hollow Knight" } as Partial<Game>))).toBe(false);
    expect(isAdult(game(15, { name: "Cookie Clicker" } as Partial<Game>))).toBe(false);
  });

  test("genres, modes et durée se cumulent ; seuls les genres présents sont comptés", () => {
    const mix = [
      game(1, { steamTags: "Horreur,Survie", steamModes: "SO", modes: null }),
      game(2, { steamTags: "Horreur,Aventure", steamModes: "S", modes: null }),
      game(3, { steamTags: "Course,Sport", steamModes: "SP", modes: null, duration: "C" }),
    ].map(complete);
    const ids = (v: Parameters<typeof libraryList>[2]) => libraryList(mix, 2, v).map((g) => g.id);
    expect(ids({ kinds: ["Horreur"] })).toEqual([1, 2]);
    expect(ids({ kinds: ["Horreur", "Survie"] })).toEqual([1]);
    expect(ids({ kinds: ["Horreur"], modes: ["Coop en ligne"] })).toEqual([1]);
    expect(ids({ modes: ["Versus canapé"] })).toEqual([3]);
    expect(ids({ length: LENGTHS.findIndex((l) => l.label === "Une soirée") })).toEqual([3]);
    expect(countBy(mix, KINDS)).toEqual([
      ["Aventure", 1],
      ["Course et conduite", 1],
      ["Sport", 1],
      ["Survie", 1],
      ["Horreur", 2],
    ]);
  });

  test("filtre manette", () => {
    const all = [game(1, { controller: 3 }), game(2, { controller: 1 }), game(3, { controller: 0 })];
    const by = (label: string) => libraryList(all, 2, { pad: PADS.findIndex((p) => p.label === label) }).map((g) => g.id);
    expect(by("Mieux à la manette")).toEqual([1]);
    expect(by("Jouable à la manette")).toEqual([1, 2]);
    expect(by("Plutôt clavier-souris")).toEqual([3]);
  });
});

describe("fiches complètes", () => {
  test("genre, modes et durée tirés de Steam", () => {
    const rdr2 = complete(game(1, { steamTags: "Monde ouvert,Scénario riche,Western,Multijoueur,Aventure,Action", steamModes: "SOV" }));
    expect([rdr2.genre, rdr2.modes, rdr2.duration, rdr2.durGuess]).toEqual(["Monde ouvert", "SOV", "L", true]);
    const portal = complete(game(2, { steamTags: "Jeu solo,Plateforme,Casse-tête,Coop", steamModes: "SLO" }));
    expect([portal.genre, portal.duration]).toEqual(["Plateforme", null]);
    const hades = complete(game(3, { steamTags: "Action et roguelike,Roguelite,Hack 'n' Slash,Scénario riche", steamModes: "S" }));
    expect([hades.genre, hades.duration]).toEqual(["Action et roguelike", null]);
    const cs = complete(game(4, { steamTags: "FPS,Tir,Multijoueur,Compétitif", steamModes: "V" }));
    expect([cs.genre, cs.duration]).toEqual(["FPS", null]);
    const walk = complete(game(5, { steamTags: "Indépendant,Aventure,Simulation de marche,Court", steamModes: "S" }));
    expect([walk.genre, walk.duration]).toEqual(["Simulation de marche", "C"]);
    const rpg = complete(game(8, { steamTags: "RPG,Indépendant,Pixel Art", steamModes: "S" }));
    expect([rpg.genre, rpg.duration]).toEqual(["RPG", "M"]);
    const adv = complete(game(9, { steamTags: "Aventure,Indépendant,Casual", steamModes: "S" }));
    expect([adv.genre, adv.duration]).toEqual(["Aventure", null]);
    const tool = complete(game(10, { steamTags: "Utilitaires,FPS,Logiciel", steamModes: "S" }));
    expect([tool.genre, tool.duration]).toEqual([null, null]);
    const f2p = complete(game(11, { steamTags: "RPG,Action,Free-to-play", steamModes: "SO" }));
    expect([f2p.genre, f2p.duration]).toEqual(["RPG", null]);
    const cod = complete(game(12, { steamTags: "FPS,Multijoueur,Seconde Guerre mondiale,Action", steamModes: "SV" }));
    expect(cod.duration).toBe(null);
    const bhop = complete(game(13, { steamTags: "Plateforme,Monde ouvert,Indépendant", steamModes: "S" }));
    expect(bhop.duration).toBe(null);
  });

  test("les infos déjà connues gardent la priorité", () => {
    const g = complete(game(6, { genre: "Rogue-lite", modes: "S", duration: "M", steamTags: "RPG", steamModes: "SO" }));
    expect([g.genre, g.modes, g.duration, g.durGuess]).toEqual(["Rogue-lite", "S", "M", undefined]);
    const xbox = complete(game(7, { storeGenre: "Action et aventure" }));
    expect([xbox.genre, xbox.modes, xbox.duration]).toEqual(["Action et aventure", null, null]);
  });
});

describe("emplacement", () => {
  test("chemin long raccourci au milieu", () => {
    expect(shortPath(String.raw`D:\Jeux Crack\Potato Please\Potato-Please-SteamRIP.com\Potato Please\PotatoPlease.exe`)).toBe(
      ["D:", "Jeux Crack", "…", "Potato Please", "PotatoPlease.exe"].join(String.fromCharCode(92)),
    );
    expect(shortPath(String.raw`C:\Jeux\Hades\Hades.exe`)).toBe(String.raw`C:\Jeux\Hades\Hades.exe`);
  });
});

describe("pépites", () => {
  const pool = Array.from({ length: 40 }, (_, i) => game(i + 1, { revScore: 9, revCount: 1000 + i, revPct: 95 } as Partial<Game>));
  const gems = (roll: number) => buildRows(pool, 1, 0, roll).find((r) => r.title === "Pépites")!;
  test("les mieux notées d'abord, puis un autre tirage à chaque relance", () => {
    expect(gems(0).items.map((it) => it.game!.id)).toEqual(gems(0).items.map((it) => it.game!.id));
    expect(gems(0).more).toBe(true);
    const a = gems(1).items.map((it) => it.game!.id),
      b = gems(2).items.map((it) => it.game!.id);
    expect(a).toHaveLength(12);
    expect(a).not.toEqual(b);
    expect(a).not.toEqual(gems(0).items.map((it) => it.game!.id));
  });
  test("pas de relance quand il y a 12 pépites ou moins", () => {
    expect(buildRows(pool.slice(0, 12), 1).find((r) => r.title === "Pépites")!.more).toBe(false);
  });
});

test("langue d'une description", () => {
  const bit = "Bitburner is a programming-based incremental game. Write scripts in JavaScript to automate the gameplay.";
  expect(inLang(bit, "fr")).toBe(false);
  expect(inLang(bit, "en")).toBe(true);
  expect(inLang("Satisfactory est un jeu de construction d'usines en vue à la première personne.", "fr")).toBe(true);
  expect(inLang("Classic MMORPG open-world Free-to-Play avec grind, PvP et un système d'amélioration.", "fr")).toBe(true);
  expect(inLang("Easy clicker game for apple enjoyers!", "fr")).toBe(false);
  expect(inLang("一个忘记自己姓名与过去的人", "fr")).toBe(false);
  expect(inLang("Reise per Zug durch verschiedene Städte", "en")).toBe(false);
});

test("durée sans jouer", () => {
  expect(idleLabel(7)).toBe("Pas joué depuis 7 mois");
  expect(idleLabel(14)).toBe("Pas joué depuis 1 an");
  expect(idleLabel(60)).toBe("Pas joué depuis 5 ans");
});
