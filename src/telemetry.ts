/**
 * Statistiques d'usage : compteurs locaux + envoi quotidien anonyme vers des compteurs publics
 * (abacus.jasoncameron.dev). Aucun compte, aucun backend, aucune donnée personnelle :
 * pas de pseudo, pas de chemins, pas de titres de jeux, pas d'identifiant d'install.
 */
const KEY = "launcher-telemetry";
const DAY_KEY = "launcher-telemetry-day";
const SENT_KEY = "launcher-telemetry-sent";
const DAYS_KEY = "launcher-telemetry-days";

const API = "https://abacus.jasoncameron.dev";
const NS = "manette-launcher";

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

export const usageText = (): string => JSON.stringify(readUsage(), null, 2);

const hit = async (key: string): Promise<boolean> => {
  try {
    const r = await fetch(`${API}/hit/${NS}/${key}`, { method: "GET", keepalive: true });
    return r.ok;
  } catch {
    return false;
  }
};

export const activeDays = (): number => readJson<string[]>(DAYS_KEY, []).length;
export const firstRunDays = (): number => {
  const since = Date.parse(readUsage().since);
  return Number.isFinite(since) ? Math.max(0, Math.round((Date.now() - since) / 86400000)) : 0;
};

export const lastSent = (): string => readJson<{ day?: string }>(SENT_KEY, {}).day ?? "";

/** Envoie au plus une fois par jour : qui est actif, quels écrans/actions, version, lancements. */
export async function sendUsage(version: string): Promise<number> {
  if (!enabled) return 0;
  const sent = readJson<{ day?: string; install?: boolean }>(SENT_KEY, {});
  const today = dayKey();
  const d = readDay();
  if (sent.day === today) return 0;
  const keys = [`dau_${today}`, `ver_${version.replace(/\./g, "_")}_${today}`];
  if (!sent.install) keys.push("install");
  if (d.launched) keys.push(`launch_${today}`);
  if (d.errors > 0) keys.push(`err_${today}`);
  for (const s of d.screens.slice(0, 12)) keys.push(`scr_${s}_${today}`);
  for (const a of d.actions.slice(0, 12)) keys.push(`act_${a}_${today}`);
  let ok = 0;
  for (const k of keys) if (await hit(k)) ok++;
  if (ok > 0) {
    write(SENT_KEY, { day: today, install: sent.install || keys.includes("install") });
    write(DAY_KEY, { ...d, screens: [], actions: [], launched: false, errors: 0 });
  }
  return ok;
}
