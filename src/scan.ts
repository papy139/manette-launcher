import { t } from "./i18n";
import type { ScanOutcome } from "./types";

/**
 * Problèmes d'un rapport de scan : erreur globale éventuelle et sources dont la lecture
 * est incomplète (`partial` ou `error`), dans l'ordre du rapport. `complete` et
 * `unavailable` sont des états normaux et ne sont pas signalés.
 */
export function scanIssues(o: ScanOutcome): { error: string | null; sources: string[] } {
  return {
    error: o.error ?? null,
    sources: o.sources.filter((s) => s.status === "partial" || s.status === "error").map((s) => s.source),
  };
}

/** Libellé affichable d'une source de détection (traduit si nécessaire, sinon tel quel). */
export function sourceLabel(source: string): string {
  return source === "Registre Windows" ? t("Registre Windows") : source;
}
