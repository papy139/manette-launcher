import { t } from "./i18n";
import type { ScanOutcome } from "./types";

export function scanIssues(o: ScanOutcome): { error: string | null; sources: string[] } {
  return {
    error: o.error ?? null,
    sources: o.sources.filter((s) => s.status === "partial" || s.status === "error").map((s) => s.source),
  };
}

export function sourceLabel(source: string): string {
  return source === "Registre Windows" ? t("Registre Windows") : source;
}
