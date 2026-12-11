import { describe, expect, test } from "bun:test";
import { achDate, achIcon, achMasked, achPct, achRecent } from "./achievements";
import type { AchItem } from "./types";

const item = (api: string, at: number | null, over: Partial<AchItem> = {}): AchItem => ({
  api,
  name: `Succès ${api}`,
  desc: "",
  icon: `icon-${api}.jpg`,
  gray: `gray-${api}.jpg`,
  hidden: 0,
  at,
  ...over,
});

describe("succès Steam", () => {
  test("pourcentage arrondi et borné", () => {
    expect(achPct(0, 51)).toBe(0);
    expect(achPct(18, 51)).toBe(35);
    expect(achPct(51, 51)).toBe(100);
    expect(achPct(3, 0)).toBe(0);
    expect(achPct(60, 51)).toBe(100);
  });

  test("trois derniers débloqués, du plus récent au plus ancien", () => {
    const items = [item("1", 100), item("2", 300), item("3", null), item("4", 200), item("5", 400)];
    expect(achRecent(items, 3).map((i) => i.api)).toEqual(["5", "2", "4"]);
    expect(achRecent(items, 1).map((i) => i.api)).toEqual(["5"]);
    expect(achRecent([item("a", null)])).toEqual([]);
    expect(items.map((i) => i.api)).toEqual(["1", "2", "3", "4", "5"]);
  });

  test("horodatages égaux : ordre stable par api", () => {
    const items = [item("b", 200), item("a", 200), item("c", 100)];
    expect(achRecent(items, 3).map((i) => i.api)).toEqual(["a", "b", "c"]);
  });

  test("succès caché verrouillé masqué, icône grise", () => {
    const locked = item("secret", null, { hidden: 1 });
    expect(achMasked(locked)).toBe(true);
    expect(achIcon(locked)).toBe("gray-secret.jpg");
    const revealed = item("secret", 500, { hidden: 1 });
    expect(achMasked(revealed)).toBe(false);
    expect(achIcon(revealed)).toBe("icon-secret.jpg");
    // Le backend sérialise un booléen.
    expect(achMasked(item("bool", null, { hidden: true }))).toBe(true);
    expect(achMasked(item("bool", 10, { hidden: true }))).toBe(false);
    expect(achMasked(item("plain", null))).toBe(false);
    expect(achIcon(item("plain", null))).toBe("gray-plain.jpg");
  });

  test("date courte française avec l'année", () => {
    const at = Date.UTC(2026, 11, 12, 18, 0, 0) / 1000;
    const d = achDate(at);
    expect(d).toMatch(/déc/);
    expect(d).toContain("2026");
  });
});
