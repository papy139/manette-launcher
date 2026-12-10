import { describe, expect, test } from "bun:test";
import { storeShares, topShares, type LibStats } from "./stats";

const stats = (over: Partial<LibStats> = {}): LibStats => ({
  playtime: 0,
  played: 0,
  launches: 0,
  installed: 0,
  library: 0,
  week: 0,
  stores: [],
  top: [],
  ...over,
});

describe("statistiques de bibliothèque", () => {
  test("parts des magasins, arrondies et sans total nul", () => {
    expect(storeShares([])).toEqual([]);
    expect(
      storeShares([
        ["Steam", 7500],
        ["Epic", 2500],
      ]),
    ).toEqual([
      { store: "Steam", time: 7500, pct: 75 },
      { store: "Epic", time: 2500, pct: 25 },
    ]);
    expect(
      storeShares([
        ["Steam", 1],
        ["Epic", 2],
        ["GOG", 4],
      ])[2]!.pct,
    ).toBe(57);
  });

  test("barres du classement proportionnelles au premier, largeur minimale", () => {
    expect(topShares([])).toEqual([]);
    const rows = topShares([
      [1, "Hades", 9000],
      [2, "Balatro", 4500],
      [3, "Pif", 1],
    ]);
    expect(rows.map((r) => r.pct)).toEqual([100, 50, 2]);
    expect(rows.map((r) => r.name)).toEqual(["Hades", "Balatro", "Pif"]);
  });
});
