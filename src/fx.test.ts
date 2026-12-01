import { expect, test } from "bun:test";
import { pickFx } from "./fx";

const g = (name: string, steamAppId: string | null = null, epicDesc: string | null = null) => ({ name, steamAppId, epicDesc });

test("aucun jeu : fond calme", () => {
  expect(pickFx(null)).toEqual(["none"]);
});

test("effet choisi à la main prioritaire", () => {
  expect(pickFx(g("Balatro", "2379780"))[0]).toBe("suits");
  expect(pickFx(g("Stardew Valley", "413150"))).toEqual(["leaves", ["#8fd14f", "#6fbf3a"]]);
});

test("chaque jeu a un effet, même inconnu", () => {
  expect(pickFx(g("Jeu Totalement Inconnu"))[0]).toBe("motes");
});

test("nom, description et genres Steam, accents compris", () => {
  expect(pickFx(g("Resident Evil Village", "999"), { desc: "Un survival horror en première personne." })[0]).toBe("dread");
  expect(pickFx(g("Forza Horizon 5"), { desc: "Pilotez des centaines de voitures." })[0]).toBe("streaks");
  expect(pickFx(g("Alan Wake"), { genres: ["Action", "Aventure"] })[0]).toBe("fireflies");
  expect(pickFx(g("Some Game"), { genres: ["Course"] })[0]).toBe("streaks");
  expect(pickFx(g("Fortnite", null, "Battle royale gratuit"))[0]).toBe("tracers");
  expect(pickFx(g("Hogwarts Legacy"), { desc: "Vivez une aventure dans le monde de la magie." })[0]).toBe("orbs");
});

test("le tag Steam le plus voté l'emporte", () => {
  const tagged = (steamTags: string) => ({ name: "Jeu", steamAppId: null, steamTags });
  expect(pickFx(tagged("Simulation,Agriculture,Hack and Slash"))[0]).toBe("pollen");
  expect(pickFx(tagged("Automation,Base Building,Open World"))[0]).toBe("gears");
  expect(pickFx(tagged("Hack and Slash,Action"))[0]).not.toBe("code");
  expect(pickFx(tagged("Card Game,Roguelike"))[0]).toBe("suits");
  expect(pickFx(tagged("Bac à sable,Construction"))[0]).not.toBe("sandstorm");
});

test("le nom compte plus que la description", () => {
  expect(pickFx(g("Space Engineers"), { desc: "Un jeu de construction avec du feu." })[0]).toBe("stars");
});
