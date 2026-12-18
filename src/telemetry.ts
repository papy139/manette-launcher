/**
 * Compteurs d'usage locaux : écrans visités, actions, lancements, erreurs, jours d'activité.
 * Aucune donnée personnelle. Le réglage « Statistiques d'usage (anonymes) » les désactive.
 */
const KEY = "launcher-telemetry";
const DAY_KEY = "launcher-telemetry-day";
const DAYS_KEY = "launcher-telemetry-days";

export interface Usage {
  v: 1;
  since: string;
  sessions: number;
  launches: number;
  errors: number;
  screens: Record<string, number>;
  actions: Record<string, number>;
}

interface Day {
  day: string;
  screens: string[];
  actions: string[];
  launched: boolean;
  errors: number;
}

const EMPTY = (): Usage => ({ v: 1, since: new Date().toISOString(), sessions: 0, launches: 0, errors: 0, screens: {}, actions: {} });
const dayKey = (d = new Date()) => d.toISOString().slice(0, 10).replace(/-/g, "");
const readJson = <T>(key: string, fallback: T): T => {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? "null");
    return raw && typeof raw === "object" ? (raw as T) : fallback;
  } catch {
    return fallback;
  }
};
const write = (key: string, v: unknown): void => {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* stockage plein */
  }
};

let enabled = true;
export const setUsageEnabled = (on: boolean): void => {
  enabled = on;
};
export const usageEnabled = (): boolean => enabled;

export const bump = (u: Usage, kind: "screen" | "action", key: string): Usage => {
  const bucket = kind === "screen" ? u.screens : u.actions;
  bucket[key] = (bucket[key] ?? 0) + 1;
  return u;
};

export const readUsage = (): Usage => {
  const raw = readJson<Usage>(KEY, EMPTY());
  return { ...EMPTY(), ...raw, screens: { ...(raw.screens ?? {}) }, actions: { ...(raw.actions ?? {}) } };
};

export const readDay = (): Day => {
  const today = dayKey();
  const raw = readJson<Day>(DAY_KEY, { day: today, screens: [], actions: [], launched: false, errors: 0 });
  return raw.day === today ? raw : { day: today, screens: [], actions: [], launched: false, errors: 0 };
};

/** Enregistre un événement (local toujours, envoi plus tard). */
export function track(kind: "screen" | "action" | "launch" | "error" | "session", key?: string): void {
  if (!enabled) return;
  const u = readUsage();
  const d = readDay();
  if (kind === "screen" || kind === "action") {
    if (!key) return;
    bump(u, kind, key);
    const arr = kind === "screen" ? d.screens : d.actions;
    if (!arr.includes(key)) arr.push(key);
  } else if (kind === "launch") {
    u.launches++;
    d.launched = true;
  } else if (kind === "error") {
    u.errors++;
    d.errors++;
  } else {
    u.sessions++;
    const today = new Date().toISOString().slice(0, 10);
    const days = readJson<string[]>(DAYS_KEY, []);
    if (!days.includes(today)) write(DAYS_KEY, [...days, today].slice(-400));
  }
  write(KEY, u);
  write(DAY_KEY, d);
}

export const resetUsage = (): void => {
  write(KEY, EMPTY());
  write(DAY_KEY, readDay());
};

export const activeDays = (): number => readJson<string[]>(DAYS_KEY, []).length;
export const firstRunDays = (): number => {
  const since = Date.parse(readUsage().since);
  return Number.isFinite(since) ? Math.max(0, Math.round((Date.now() - since) / 86400000)) : 0;
};

export const sanitize = (msg: string): string =>
  msg
    .replace(/\b(key|api_?key|token|access_token|client_id|client_secret|secret|password)=[^&\s"'<>]+/gi, "$1=<cle>")
    .replace(/\bBearer\s+[^\s"'<>]+/gi, "Bearer <cle>")
    .replace(/[^\s@"'<>:/\\]+@[^\s@"'<>]+\.[a-z]{2,}/gi, "<email>")
    .replace(/([\\/])(Users|home)[\\/][^\\/"'<>|\r\n]+/gi, "$1$2/<nom>")
    .replace(/file:\/{2,3}[^\s"'<>|]+/gi, "<chemin>")
    .replace(/[A-Za-z]:[\\/][^\s"'<>|]+/g, "<chemin>")
    .replace(/\\\\[^\s"'<>|]+/g, "<chemin>")
    .replace(/\/(Users|home)\/[^\s"'<>|]+/g, "<chemin>")
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, "<cle>")
    .replace(/\s+/g, " ")
    .slice(0, 300);
