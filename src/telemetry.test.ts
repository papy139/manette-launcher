import { describe, expect, test } from "bun:test";
import { bump, type Usage } from "./telemetry";

const empty = (): Usage => ({ v: 1, since: "", sessions: 0, launches: 0, errors: 0, screens: {}, actions: {} });

describe("compteurs d'usage", () => {
  test("incrémente écrans et actions séparément", () => {
    const u = empty();
    bump(u, "screen", "lib");
    bump(u, "screen", "lib");
    bump(u, "action", "search");
    expect(u.screens.lib).toBe(2);
    expect(u.actions.search).toBe(1);
    expect(u.screens.search).toBeUndefined();
  });
});
