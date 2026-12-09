import { expect, test } from "bun:test";
import { goldens } from "./rails";
import type { Game } from "./types";

const game = (id: number, over: Partial<Game> = {}): Game =>
  ({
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
    installed: true,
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
    revPct: 95,
    revCount: 5000,
    revScore: 9,
    ...over,
  }) as Game;

test("jeux dorés : installés, bien notés, pas joués récemment, proches de tes goûts", () => {
  const now = 2_000_000_000;
  const played = game(1, { playtime: 300_000, lastPlayed: now, steamTags: "Horreur,Coop" });
  const list = [
    played,
    game(2, { steamTags: "Course" }),
    game(3, { steamTags: "Horreur,Survie" }),
    game(4, { installed: false, steamTags: "Horreur" }),
    game(5, { revPct: 40, revScore: 4, steamTags: "Horreur" }),
    game(6, { playtime: 60, lastPlayed: now - 5 * 86400, steamTags: "Horreur" }),
  ];
  expect(goldens(list, list, now).map((g) => g.id)).toEqual([3, 2]);
});
