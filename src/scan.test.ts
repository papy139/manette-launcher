import { describe, expect, test } from "bun:test";
import { setLang } from "./i18n";
import { scanIssues, sourceLabel } from "./scan";
import type { ScanOutcome, ScanSource, ScanStatus } from "./types";

const source = (name: string, status: ScanStatus, detail?: string): ScanSource => ({ source: name, status, ...(detail ? { detail } : {}) });

const report = (over: Partial<ScanOutcome> = {}): ScanOutcome => ({
  changed: false,
  sources: [],
  warnings: [],
  ...over,
});

describe("rapport de scan", () => {
  test("clean : aucune erreur ni source à signaler", () => {
    const r = report({ sources: [source("Steam", "complete"), source("Epic", "unavailable"), source("Dossier", "complete")] });
    expect(scanIssues(r)).toEqual({ error: null, sources: [] });
  });

  test("erreur seule : renvoyée telle quelle, sans source", () => {
    const r = report({ error: "base illisible", sources: [source("Steam", "complete")] });
    expect(scanIssues(r)).toEqual({ error: "base illisible", sources: [] });
  });

  test("sources partielles ou en erreur, dans l'ordre du rapport", () => {
    const r = report({
      sources: [
        source("Epic", "partial", "images non enregistrées"),
        source("Steam", "complete"),
        source("Registre Windows", "error", "accès refusé"),
        source("GOG", "unavailable"),
        source("Dossier", "partial"),
      ],
    });
    expect(scanIssues(r)).toEqual({ error: null, sources: ["Epic", "Registre Windows", "Dossier"] });
  });

  test("erreur globale et sources incomplètes peuvent coexister", () => {
    const r = report({ error: "échec", sources: [source("Epic", "error"), source("Heroic", "unavailable")] });
    expect(scanIssues(r)).toEqual({ error: "échec", sources: ["Epic"] });
  });

  test("absence d'erreur et de rapport : rien à signaler", () => {
    expect(scanIssues(report())).toEqual({ error: null, sources: [] });
  });
});

describe("libellé des sources", () => {
  test("le registre Windows est traduit en anglais", () => {
    setLang("en");
    try {
      expect(sourceLabel("Registre Windows")).toBe("Windows registry");
      expect(sourceLabel("Steam")).toBe("Steam");
      expect(sourceLabel("itch.io")).toBe("itch.io");
      expect(sourceLabel("Dossier")).toBe("Dossier");
      expect(sourceLabel("Source inconnue")).toBe("Source inconnue");
    } finally {
      setLang("fr");
    }
  });

  test("les autres noms sont renvoyés tels quels en français", () => {
    setLang("fr");
    expect(sourceLabel("Registre Windows")).toBe("Registre Windows");
    for (const name of [
      "Steam",
      "Epic",
      "Heroic",
      "GOG",
      "Amazon Games",
      "EA app",
      "Battle.net",
      "Rockstar",
      "Ubisoft Connect",
      "Xbox",
      "Humble",
      "Legacy Games",
      "Riot",
      "Dossier",
    ]) {
      expect(sourceLabel(name)).toBe(name);
    }
  });
});
