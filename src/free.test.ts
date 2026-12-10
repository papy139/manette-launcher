import { describe, expect, test } from "bun:test";
import { dedupeFree, freeCore, freeLive } from "./free";
import type { FreeGame } from "./types";

const offer = (over: Partial<FreeGame>): FreeGame => ({
  store: "Epic",
  title: "Skull and Bones",
  slug: "skull-and-bones",
  wide: "w.jpg",
  tall: "t.jpg",
  from: "2026-12-10T16:00:00.000Z",
  until: "2026-12-17T16:00:00.000Z",
  now: true,
  dlc: false,
  owned: false,
  base: null,
  baseId: null,
  baseOwned: false,
  desc: "",
  appid: null,
  ...over,
});

describe("jeux gratuits", () => {
  test("statut calculé depuis les dates, pas depuis le drapeau", () => {
    const f = offer({ now: false });
    expect(freeLive(f, Date.parse("2026-12-10T15:59:00Z"))).toBe(false);
    expect(freeLive(f, Date.parse("2026-12-10T17:00:00Z"))).toBe(true);
    expect(freeLive(f, Date.parse("2026-12-17T17:00:00Z"))).toBe(false);
    expect(freeLive(offer({ from: "", until: "", now: true }))).toBe(true);
  });

  test("le titre de base ignore l'édition", () => {
    expect(freeCore("Skull and Bones Deluxe Edition")).toBe("skullandbones");
    expect(freeCore("Skull and Bones")).toBe("skullandbones");
    expect(freeCore("Hades II")).toBe("hadesii");
  });

  test("un même jeu n'apparaît qu'une fois, en gardant la meilleure offre", () => {
    const list = [
      offer({ title: "Skull and Bones Deluxe Edition", owned: false }),
      offer({ title: "Skull and Bones", owned: true }),
      offer({ title: "Autre Jeu", slug: "autre" }),
    ];
    const out = dedupeFree(list, Date.parse("2026-12-11T00:00:00Z"));
    expect(out.length).toBe(2);
    const skull = out.find((f) => freeCore(f.title) === "skullandbones")!;
    expect(skull.owned).toBe(true, "l'info « déjà obtenu » est conservée");
  });
});
