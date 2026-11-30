// Navigation à la croix : où va la sélection, et quand on bute contre un bord (null).
import { describe, expect, test } from "bun:test";
import { moveInGrid, moveInRow } from "./nav";

describe("moveInRow", () => {
  test("bute au début et à la fin de la rangée", () => {
    expect(moveInRow(0, 5, -1)).toBeNull();
    expect(moveInRow(4, 5, 1)).toBeNull();
  });
  test("avance d'une case", () => {
    expect(moveInRow(2, 5, 1)).toBe(3);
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
