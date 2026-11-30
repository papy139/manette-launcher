// Effet d'ambiance de chaque jeu : un effet choisi à la main, sinon un fond calme.
import { expect, test } from "bun:test";
import { fxOf } from "./fx";

test("jeu sans effet (ou sans appid Steam) : fond calme", () => {
  expect(fxOf("999999999")).toEqual(["none"]);
  expect(fxOf(null)).toEqual(["none"]);
});

test("Balatro : symboles de cartes", () => {
  expect(fxOf("2379780")[0]).toBe("suits");
});

test("Stardew Valley : feuilles vertes, avec leur couleur propre", () => {
  expect(fxOf("413150")).toEqual(["leaves", ["#8fd14f", "#6fbf3a"]]);
});
