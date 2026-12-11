import { describe, expect, it } from "bun:test";
import { gamesFromPayload, type GamesPayload } from "./gamePayload";
import type { Game } from "./types";

describe("charge utile compacte", () => {
  it("reconstruit les jeux depuis les lignes positionnelles", () => {
    const payload: GamesPayload = {
      v: 1,
      keys: ["id", "name", "installed", "playtime"],
      rows: [
        [1, "Half-Life", true, 3600],
        [2, "Portal", false, 0],
      ],
    };
    const games = gamesFromPayload(payload);
    expect(games).toHaveLength(2);
    expect(games[0]!.id).toBe(1);
    expect(games[0]!.name).toBe("Half-Life");
    expect(games[0]!.installed).toBe(true);
    expect(games[0]!.playtime).toBe(3600);
    expect(games[1]!.installed).toBe(false);
  });

  it("accepte encore l'ancien format en tableau d'objets", () => {
    const legacy = [{ id: 3, name: "Doom" }] as Game[];
    expect(gamesFromPayload(legacy)).toBe(legacy);
  });

  it("garde les valeurs nulles telles quelles", () => {
    const games = gamesFromPayload({ v: 1, keys: ["id", "genre"], rows: [[7, null]] });
    expect(games[0]!.id).toBe(7);
    expect(games[0]!.genre).toBeNull();
  });
});
