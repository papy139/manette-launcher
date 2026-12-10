import { describe, expect, test } from "bun:test";
import { otherRunning } from "./running";
import type { Game } from "./types";

const g = (id: number, name: string): Game => ({ id, name }) as Game;

describe("lancement avec un autre jeu en cours", () => {
  const all = [g(1, "Fortnite"), g(2, "Hades"), g(3, "Balatro")];

  test("signale les autres jeux en cours, pas celui qu'on lance", () => {
    expect(otherRunning([1], all, 2)).toEqual(["Fortnite"]);
    expect(otherRunning([2], all, 2)).toEqual([]);
  });

  test("plusieurs jeux en cours ou un jeu inconnu", () => {
    expect(otherRunning([1, 3], all, 2)).toEqual(["Fortnite", "Balatro"]);
    expect(otherRunning([99], all, 2)).toEqual([]);
    expect(otherRunning([], all, 2)).toEqual([]);
  });
});
