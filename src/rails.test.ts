import { describe, expect, test } from "bun:test";
import { buildRows, complete, daySeed, FILTERS, isAdult, libraryList, MOODS, PADS } from "./rails";
import type { Game } from "./types";

const game = (id: number, over: Partial<Game> = {}): Game => ({
  id, name: `Jeu ${id}`, norm: `jeu${id}`, tags: "", pad: null, genre: null, modes: null,
  duration: null, pitch: null, stores: "Steam", installed: false, playtime: 0, steamAppId: String(id), epicAppName: null, lastPlayed: null, favorite: false, epicTall: null, epicWide: null, epicDesc: null, steamTags: "", controller: null,
  ...over,
});
const annotated = Array.from({ length: 40 }, (_, i) =>
  game(i + 1, { pad: 3, modes: ["SL", "SO", "S", "SLO"][i % 4]!, duration: (["C", "M", "L", "I"] as const)[i % 4]! }));
const ids = (games: Game[], seed: number) => buildRows(games, seed).find((r) => r.title === "Pour ce soir")!.items.map((it) => it.game?.id ?? "dé");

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
    expect(row.items.map((it) => it.why)).toContain("Fait pour la manette");
  });

  test("Pour ce soir marche sans aucune note perso (bibliothèque d'un nouvel utilisateur)", () => {
    const now = 2_000_000_000, day = 86400;
    const plain = [
      game(1, { favorite: true, playtime: 7200, lastPlayed: now - 40 * day }),
      game(2, { playtime: 9000, lastPlayed: now - 200 * day }),
      game(3, { installed: true }),
      game(4, { installed: true, stores: "Epic" }),
      ...[5, 6, 7].map((i) => game(i, { playtime: 60, lastPlayed: now - i })),
    ];
    const row = buildRows(plain, 7, now).find((r) => r.title === "Pour ce soir")!;
    expect(row.items.map((it) => [it.game!.id, it.why])).toEqual([[1, "Un de tes favoris"], [3, "Installé, jamais lancé"], [2, "Pas joué depuis 7 mois"]]);
  });

  test("Reprendre : le dernier lancé d'abord, les dates inconnues à la fin, 12 au plus", () => {
    const played = [
      game(1, { playtime: 100, lastPlayed: null }), game(2, { playtime: 50, lastPlayed: 1000 }),
      game(3, { playtime: 900, lastPlayed: 3000 }), game(4, { playtime: 0, lastPlayed: 5000 }),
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
  const all = [game(1, { name: "Écho" }), game(2, { name: "alpha", playtime: 60 }), game(3, { name: "Bravo", installed: true }), game(4, { name: "Delta", pad: 2 })];
  test("Ma collection (défaut) exclut un jeu ni joué, ni installé, ni annoté", () => {
    expect(FILTERS[0]!.label).toBe("Ma collection");
    expect(libraryList(all, 0).map((g) => g.id)).toEqual([2, 3, 4]);
  });
  test("Tout garde tout, trié par nom sans tenir compte des accents ni de la casse", () => {
    expect(FILTERS[2]!.label).toBe("Tout");
    expect(libraryList(all, 2).map((g) => g.name)).toEqual(["alpha", "Bravo", "Delta", "Écho"]);
  });
  test("le tri et la plateforme s'appliquent par-dessus la catégorie", () => {
    const mix = [game(1, { name: "A", stores: "Epic", playtime: 10, lastPlayed: 5 }), game(2, { name: "B", playtime: 99, lastPlayed: 1 }), game(3, { name: "C", stores: "Epic,Steam", installed: true })];
    expect(libraryList(mix, 2, 1).map((g) => g.id)).toEqual([1, 2, 3]);
    expect(libraryList(mix, 2, 2).map((g) => g.id)).toEqual([2, 1, 3]);
    expect(libraryList(mix, 2, 3).map((g) => g.id)).toEqual([3, 1, 2]);
    expect(libraryList(mix, 2, 0, 1).map((g) => g.id)).toEqual([2, 3]);
    expect(libraryList(mix, 2, 0, 2).map((g) => g.id)).toEqual([1, 3]);
    expect(libraryList(mix, 2, 0, 3)).toEqual([]);
  });
  test("« Jamais lancé » ne compte que les jeux dont on connaît le temps (Steam)", () => {
    const mix = [game(1, { stores: "Microsoft Store", installed: true }), game(2), game(3, { playtime: 5 })];
    expect(libraryList(mix, 2, 0, 0, MOODS.findIndex((m) => m.label === "Jamais lancé")).map((g) => g.id)).toEqual([2]);
  });
  test("envies d'après les tags Steam, pour tout le monde", () => {
    const mix = [game(1, { steamTags: "Horreur,Survie" }), game(2, { steamTags: "Course,Sport", controller: 3 }), game(3, { tags: "Horror" })];
    const by = (label: string) => libraryList(mix, 2, 0, 0, MOODS.findIndex((m) => m.label === label)).map((g) => g.id);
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
    expect(isAdult(game(1, { descriptors: "5" } as Partial<Game>))).toBe(true);
    expect(isAdult(game(2, { descriptors: "2,5" } as Partial<Game>))).toBe(true);
    expect(isAdult(game(3, { descriptors: "" } as Partial<Game>))).toBe(false);
    expect(isAdult(game(4, { descriptors: "", steamTags: "Nudité,Action" } as Partial<Game>))).toBe(true);
  });

  test("filtre manette", () => {
    const all = [game(1, { controller: 3 }), game(2, { controller: 1 }), game(3, { controller: 0 })];
    const by = (label: string) => libraryList(all, 2, 0, 0, 0, PADS.findIndex((p) => p.label === label)).map((g) => g.id);
    expect(by("Fait pour la manette")).toEqual([1]);
    expect(by("Jouable à la manette")).toEqual([1, 2]);
    expect(by("Plutôt clavier")).toEqual([3]);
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
