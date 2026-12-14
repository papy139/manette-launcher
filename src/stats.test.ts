import { describe, expect, test } from "bun:test";
import { heatCells, heatLevel, storeShares, topShares, topValues, weekTrend, type LibStats } from "./stats";

const stats = (over: Partial<LibStats> = {}): LibStats => ({
  playtime: 0,
  played: 0,
  launches: 0,
  installed: 0,
  library: 0,
  week: 0,
  stores: [],
  top: [],
  plays: 0,
  avg_play: 0,
  longest_play: 0,
  week_seconds: 0,
  prev_week_seconds: 0,
  days: [],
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
  });

  test("niveaux de chaleur", () => {
    expect(heatLevel(0)).toBe(0);
    expect(heatLevel(60)).toBe(1);
    expect(heatLevel(1200)).toBe(2);
    expect(heatLevel(3000)).toBe(3);
    expect(heatLevel(9000)).toBe(4);
  });

  test("calendrier : 52 semaines alignées lundi, jours futurs exclus", () => {
    const cells = heatCells([], 52);
    expect(cells.length).toBeGreaterThan(300);
    expect(cells.length).toBeLessThanOrEqual(364);
    expect(cells.every((c) => c.col >= 0 && c.col < 52 && c.row >= 0 && c.row < 7)).toBe(true);
    // Date de référence injectée : le test ne dépend plus du jour où il tourne.
    const ref = new Date(2026, 11, 14); // lundi 14 décembre 2026
    const dated = heatCells(
      [
        ["2026-12-10", 4000],
        ["2026-12-15", 100],
      ],
      2,
      ref,
    );
    const hit = dated.find((c) => c.date === "2026-12-10");
    expect(hit?.level).toBe(4);
    expect(hit?.seconds).toBe(4000);
    expect(dated.some((c) => c.date === "2026-12-15")).toBe(false);
    expect(dated.some((c) => c.date === "2026-12-14")).toBe(true);
  });

  test("tendance hebdomadaire", () => {
    expect(weekTrend(stats())).toBe(0);
    expect(weekTrend(stats({ week_seconds: 3600 }))).toBeNull();
    expect(weekTrend(stats({ week_seconds: 7200, prev_week_seconds: 3600 }))).toBe(100);
    expect(weekTrend(stats({ week_seconds: 1800, prev_week_seconds: 3600 }))).toBe(-50);
  });

  test("top des valeurs séparées par des virgules", () => {
    const top = topValues(["Action, RPG", "RPG, Coop", "Free-to-play, Action"]);
    expect(top[0]).toEqual({ value: "Action", n: 2 });
    expect(top[1]).toEqual({ value: "RPG", n: 2 });
    expect(top.find((x) => /free/i.test(x.value))).toBeUndefined();
  });
});
