import { SUPABASE_ANON, SUPABASE_URL } from "./config";
import { gfxLevel } from "./gfx";
import { gpuFamily, osLabel, perf, sampleFps, webviewVersion } from "./perf";
import { useStore } from "./store";
import { activeDays, firstRunDays, readDay, readUsage, usageEnabled } from "./telemetry";

const INSTALL_KEY = "launcher-install-id";
const SENT_KEY = "launcher-telemetry-supabase";
const ERRORS_KEY = "launcher-error-log";

const read = <T>(key: string, fallback: T): T => {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "null");
    return v && typeof v === "object" ? (v as T) : fallback;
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

export const supabaseReady = (): boolean => SUPABASE_URL.length > 0 && SUPABASE_ANON.length > 0;

/** Identifiant aléatoire d'installation (aucun lien avec la machine ni avec l'utilisateur). */
const installId = (): string => {
  let id = "";
  try {
    id = localStorage.getItem(INSTALL_KEY) ?? "";
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(INSTALL_KEY, id);
    }
  } catch {
    id = "anon";
  }
  return id;
};

/** Message nettoyé : aucune trace de chemin local, longueur bornée. */
export const sanitize = (msg: string): string =>
  msg
    .replace(/[A-Za-z]:\\[^\s"'<>|]+/g, "<chemin>")
    .replace(/\\\\[^\s"'<>|]+/g, "<chemin>")
    .replace(/\s+/g, " ")
    .slice(0, 300);

/** Garde les dernières erreurs (5 max) pour le prochain envoi. */
export const logError = (msg: string): void => {
  const list = read<string[]>(ERRORS_KEY, []);
  const clean = sanitize(msg);
  if (!clean || list.includes(clean)) return;
  write(ERRORS_KEY, [...list, clean].slice(-5));
};

const post = async (table: string, row: Record<string, unknown>): Promise<boolean> => {
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/${table}`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_ANON,
        Authorization: `Bearer ${SUPABASE_ANON}`,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify(row),
    });
    return r.ok;
  } catch {
    return false;
  }
};

export const lastSupabaseSend = (): string => read<{ day?: string }>(SENT_KEY, {}).day ?? "";

/** Envoie le résumé du jour (usage + technique) et les erreurs récentes, au plus une fois par jour. */
export async function sendReports(version: string): Promise<boolean> {
  if (!usageEnabled() || !supabaseReady()) return false;
  const day = new Date().toISOString().slice(0, 10);
  if (read<{ day?: string }>(SENT_KEY, {}).day === day) return false;
  const d = readDay();
  const u = readUsage();
  const st = useStore.getState();
  const s = st.settings;
  const all = st.allGames;
  // FPS médian : une courte mesure, seulement si la fenêtre est visible sur l'accueil.
  if (!document.hidden && st.screen === "home" && !perf.fps) perf.fps = await sampleFps();
  const stores = new Set(
    all.flatMap((g) =>
      g.stores
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ).size;
  const base = { day, app_version: version, os: osLabel(), install_id: installId() };
  const ok = await post("reports", {
    ...base,
    screens: d.screens.slice(0, 20),
    actions: d.actions.slice(0, 20),
    launched: d.launched,
    errors: d.errors,
    sessions: u.sessions,
    boot_ms: perf.bootMs,
    webview: webviewVersion(),
    gpu: gpuFamily(),
    gfx: gfxLevel(),
    ui_scale: s.uiScale,
    lang: s.lang,
    theme: s.theme,
    games: all.length,
    stores,
    lib_load_ms: perf.libLoadMs,
    fps: perf.fps,
    device_days: activeDays(),
    first_run_days: firstRunDays(),
    app_minutes: Math.round(performance.now() / 60000),
  });
  const errs = read<string[]>(ERRORS_KEY, []);
  for (const message of errs) await post("logs", { ...base, level: "error", message });
  if (ok) {
    write(SENT_KEY, { day });
    write(ERRORS_KEY, []);
  }
  return ok;
}
