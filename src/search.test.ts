import { expect, test } from "bun:test";
import { normName, search } from "./rails";
import type { Game } from "./types";

const game = (id: number, name: string, over: Partial<Game> = {}) =>
  ({ id, name, norm: name.toLowerCase().replace(/[^a-z0-9]/g, ""), installed: false, playtime: 0, lastPlayed: null, revCount: null, ...over }) as Game;

test("recherche : nom d'abord, puis installé, joué, connu", () => {
  const games = [
    game(1, "Horizon Beyond", { revCount: 40 }),
    game(2, "Horizon Zero Dawn", { revCount: 200000 }),
    game(3, "Endless Horizons", { revCount: 900000 }),
    game(4, "Horizon Launcher", { installed: true }),
    game(5, "Forza Horizon 5", { revCount: 150000 }),
    game(6, "Horizon Chase", { playtime: 3600 }),
    game(7, "Horizon"),
  ];
  expect(search(games, "horizon").map((g) => g.id)).toEqual([7, 4, 6, 2, 1, 3, 5]);
  expect(search(games, "zero dawn").map((g) => g.id)).toEqual([2]);
});

test("recherche en cyrillique et avec accents", () => {
  expect(normName("Ведьмак 3")).toBe("ведьмак3");
  expect(normName("Pokémon : Édition!")).toBe("pokemonedition");
  const list = [game(1, "Ведьмак 3", { norm: "ведьмак3" }), game(2, "Portal")];
  expect(search(list, "ведь").map((x) => x.id)).toEqual([1]);
});
