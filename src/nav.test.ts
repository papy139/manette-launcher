import { describe, expect, test } from "bun:test";
import { moveInGrid, moveInRow, visibleRange } from "./nav";

describe("moveInRow", () => {
  test("bute au début et à la fin de la rangée", () => {
    expect(moveInRow(0, 5, -1)).toBeNull();
    expect(moveInRow(4, 5, 1)).toBeNull();
  });
  test("avance d'une case", () => {
    expect(moveInRow(2, 5, 1)).toBe(3);
    expect(moveInRow(0, 5, -1, true)).toBe(4);
    expect(moveInRow(4, 5, 1, true)).toBe(0);
    expect(moveInRow(0, 0, 1, true)).toBeNull();
  });
});

describe("moveInGrid (10 jeux, 4 colonnes)", () => {
  test("monter depuis la 1re rangée sort vers les filtres", () => {
    expect(moveInGrid(0, 10, 4, "up")).toBe("out-up");
  });
  test("descendre vers une rangée incomplète va au dernier jeu", () => {
    expect(moveInGrid(5, 10, 4, "down")).toBe(9);
    expect(moveInGrid(7, 10, 4, "down")).toBe(9);
  });
  test("bute en bas, en fin et en début de rangée", () => {
    expect(moveInGrid(9, 10, 4, "down")).toBeNull();
    expect(moveInGrid(3, 10, 4, "right")).toBeNull();
    expect(moveInGrid(4, 10, 4, "left")).toBeNull();
  });
});

describe("visibleRange (grille virtualisée)", () => {
  test("19 722 jeux : on ne crée que les rangées visibles, plus une au-dessus et une en dessous", () => {
    const r = visibleRange(10000, 7, 19722, 3);
    expect(r.to - r.from).toBeLessThanOrEqual(35);
    expect(r.from).toBeLessThanOrEqual(10000);
    expect(r.to).toBeGreaterThan(10000);
  });
  test("petite liste : tout, à partir du haut", () => {
    expect(visibleRange(0, 7, 5, 3)).toEqual({ from: 0, to: 5, firstRow: 0 });
  });
  test("la rangée sélectionnée reste en 2e position", () => {
    expect(visibleRange(15, 7, 100, 3).firstRow).toBe(1);
  });
  test("place pour une seule rangée entière : la sélection passe en haut (jamais coupée)", () => {
    expect(visibleRange(15, 7, 100, 2, 1).firstRow).toBe(2);
  });
});
