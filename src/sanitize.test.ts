import { describe, expect, test } from "bun:test";
import { sanitize } from "./telemetry";

describe("sanitize", () => {
  test("chemins Windows, barres dans les deux sens et nom avec espace", () => {
    for (const m of [
      "x C:\\Users\\Jean Dupont\\AppData\\a.exe y",
      "x C:/Users/Jean Dupont/AppData/a.exe y",
      "x file:///C:/Users/jean/a.exe y",
      "x \\\\serveur\\partage\\jean y",
      "x /Users/jean/a y",
    ]) {
      const r = sanitize(m);
      expect(r).not.toMatch(/jean|Dupont|serveur/i);
      expect(r.startsWith("x ")).toBe(true);
    }
  });

  test("clés et jetons masqués", () => {
    const r = sanitize(
      "GET https://api.steampowered.com/x?key=ABCDEF0123456789ABCDEF0123456789&steamid=1 Bearer abc.def client_secret=zz9 jean@mail.fr a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6",
    );
    expect(r).not.toMatch(/ABCDEF0123|abc\.def|zz9|jean@|a1B2c3/);
    expect(r).toContain("steamid=1");
  });

  test("message ordinaire intact et borné", () => {
    expect(sanitize("Steam ne répond pas")).toBe("Steam ne répond pas");
    expect(sanitize("a".repeat(400).replace(/a/g, "a ")).length).toBe(300);
  });
});
