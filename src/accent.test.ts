// Couleur d'accent : toujours assez vive et assez claire pour être lisible sur le fond sombre.
import { expect, test } from "bun:test";
import { clampAccent, hslLum } from "./accent";

const parse = (css: string) => css.match(/hsl\((\d+) (\d+)% (\d+)%\)/)!.slice(1).map(Number) as [number, number, number];

test("un bleu foncé est éclairci jusqu'à un contraste suffisant, avec du texte noir dessus", () => {
  const a = clampAccent(225, 0.72, 0.5);
  const [h, s, l] = parse(a.css);
  expect(hslLum(h, s / 100, l / 100)).toBeGreaterThanOrEqual(0.2);
  expect(a.on).toBe("#0a0a0a");
});

test("un rouge vif garde sa teinte", () => {
  expect(clampAccent(0, 0.96, 0.56).css.startsWith("hsl(0 ")).toBe(true);
});

test("une couleur terne est ravivée (saturation au moins 72 %)", () => {
  const [, s] = parse(clampAccent(120, 0.3, 0.55).css);
  expect(s).toBeGreaterThanOrEqual(72);
});
