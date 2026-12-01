import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { THEMES } from "../accent";
import { useEffect, useRef, useState } from "react";
import { ICONS, type IconName } from "../icons";
import { currentDevice, onAction } from "../input";
import { moveInRow } from "../nav";
import { SFX, SFX_PACKS } from "../sfx";
import { loadGames, useStore, type FontKind, type QmSub, type Section, type Settings } from "../store";
import type { Game } from "../types";
import { SPLASHES } from "./Splash";
import { t } from "../i18n";

export const FONTS: Record<FontKind, { label: string; display: string; text: string }> = {
  neon: { label: "Néon", display: "'Unbounded', sans-serif", text: "'Chakra Petch', sans-serif" },
  sport: { label: "Sport", display: "Bahnschrift, 'Segoe UI', sans-serif", text: "Bahnschrift, 'Segoe UI', sans-serif" },
  systeme: { label: "Windows", display: "'Segoe UI Variable Display', 'Segoe UI', sans-serif", text: "'Segoe UI Variable Text', 'Segoe UI', sans-serif" },
  terminal: { label: "Terminal", display: "Consolas, monospace", text: "Consolas, monospace" },
};

type Val = Settings[keyof Settings];
interface Row {
  label: string;
  icon?: IconName;
  kind: "toggle" | "cycle" | "level" | "text" | "link" | "action";
  get: (s: Settings) => Val;
  change?: (dir: -1 | 1) => void;
  opts?: { v: Val; label: string }[];
  to?: QmSub;
  placeholder?: string;
  max?: number;
  key?: keyof Settings;
}

const st = () => useStore.getState();
const set = (p: Partial<Settings>) => st().setOpt(p);
const toggle = (label: string, key: keyof Settings, icon?: IconName): Row => ({
  label, icon, kind: "toggle", get: (s) => s[key], change: () => { SFX.toggle(); set({ [key]: !st().settings[key] }); },
});
const level = (label: string, key: keyof Settings, icon?: IconName): Row => ({
  label, icon, kind: "level", get: (s) => s[key],
  change: (d) => { set({ [key]: Math.round(Math.min(1, Math.max(0, (st().settings[key] as number) + d * 0.1)) * 10) / 10 }); SFX.toggle(); },
});
const cycle = (label: string, key: keyof Settings, opts: { v: Val; label: string }[], icon?: IconName, after?: () => void): Row => ({
  label, icon, kind: "cycle", get: (s) => s[key], opts,
  change: (d) => {
    const i = opts.findIndex((o) => o.v === st().settings[key]);
    const v = opts[(i + d + opts.length) % opts.length]!.v;
    if (key === "splash") st().setSplash(v as Settings["splash"]); else set({ [key]: v });
    (after ?? SFX.toggle)();
  },
});
const text = (label: string, key: "name" | "splashText", placeholder: string, max: number, icon?: IconName): Row => ({
  label, icon, kind: "text", get: (s) => s[key], key, placeholder, max,
});
const link = (label: string, to: QmSub, icon?: IconName, get: (s: Settings) => Val = () => ""): Row => ({ label, icon, kind: "link", to, get });
const action = (label: string, icon: IconName, value: string, run: () => void): Row => ({ label, icon, kind: "action", get: () => value, change: run });

const addGame = () => {
  SFX.ok();
  invoke<string | null>("add_game_exe").then(
    (name) => { if (name) { st().showToast(t("{name} ajouté à la bibliothèque", { name })); void loadGames(); } },
    () => st().showToast(t("Impossible d'ajouter ce jeu")),
  );
};
const installUpdate = () => {
  SFX.ok();
  st().showToast(t("Téléchargement de la mise à jour…"));
  invoke("install_update").catch(() => st().showToast(t("Mise à jour impossible pour le moment")));
};

let armed = { what: "", at: 0 };
const power = (what: string, label: string) => {
  if (armed.what !== what || Date.now() - armed.at > 4000) {
    armed = { what, at: Date.now() };
    SFX.toggle();
    st().showToast(t("Appuie encore pour {action}", { action: t(label) }));
    return;
  }
  armed = { what: "", at: 0 };
  SFX.ok();
  invoke("power", { action: what }).catch(() => st().showToast(t("Action impossible")));
};

export const hiddenRows = (games: Game[]): Row[] =>
  games.length
    ? games.map((g) => action(g.name, "search", "Voir ›", () => { SFX.ok(); st().setQm(false); st().openPage(g.id, st().screen === "page" ? st().from : (st().screen as Section)); }))
    : [{ label: "Aucun jeu masqué", kind: "action", get: () => "" }];

export const PANELS: Record<"profile" | "sound" | "display" | "options" | "power", Row[]> = {
  profile: [
    text("Pseudo", "name", "Joueur", 20, "solo"),
    link("Avatar", "avatar", "photo"),
    text("Texte au lancement", "splashText", "Manette Launcher", 24, "play"),
  ],
  sound: [
    level("Volume général", "volume", "vol"),
    toggle("Son des bandes-annonces", "music", "music"),
    level("Volume des bandes-annonces", "volTrailer"),
    toggle("Musique d'ambiance", "bgm", "music"),
    level("Volume de la musique", "volBgm"),
    toggle("Sons d'interface", "ui", "click"),
    level("Volume de l'interface", "volUi"),
    toggle("Vibrations de la manette", "vibration", "pad"),
    cycle("Sons de navigation", "sfxPack", Object.entries(SFX_PACKS).map(([v, p]) => ({ v, label: p.label })), "click", () => SFX.ok()),
  ],
  options: [
    toggle("Rangée « Ajoutés récemment »", "showRecent", "down"),
    toggle("Rangée « Pépites »", "showGems", "spark"),
    toggle("Avis des joueurs sur la fiche", "showReviews", "heart"),
    toggle("Place prise par les jeux", "showSizes", "sort"),
    toggle("Mises à jour en attente (Steam)", "showUpdates", "down"),
    toggle("Rangée « Jeux gratuits » (Epic, Steam)", "showEpicFree", "play"),
    toggle("Masquer les jeux pour adultes (PEGI 18, NSFW)", "hideAdult", "search"),
  ],
  power: [
    action("Mettre en veille", "clock", "", () => power("sleep", "mettre le PC en veille")),
    action("Redémarrer", "full", "", () => power("restart", "redémarrer le PC")),
    action("Éteindre", "full", "", () => power("off", "éteindre le PC")),
  ],
  display: [
    cycle("Effet de lancement", "splash", SPLASHES.map((s) => ({ v: s.k, label: s.label })), "play"),
    toggle("Effets d'ambiance", "fx", "spark"),
    cycle("Couleur", "theme", THEMES.map((t) => ({ v: t.v, label: t.label })), "brush"),
    cycle("Police", "font", Object.entries(FONTS).map(([v, f]) => ({ v, label: f.label })), "brush"),
    cycle("Langue", "lang", [{ v: "fr", label: "Français" }, { v: "en", label: "English" }], "online"),
    cycle("Heure", "clock24", [{ v: true, label: "24 h" }, { v: false, label: "12 h" }], "clock"),
  ],
};

export function mainRows(full: boolean, setFull: (f: boolean) => void, hasKey: boolean, update: string | null): Row[] {
  return [
    link("Profil", "profile", "solo", (s) => s.name || "Joueur"),
    link("Son", "sound", "vol"),
    link("Affichage", "display", "brush"),
    {
      label: "Plein écran", icon: "full", kind: "toggle", get: () => full,
      change: () => { SFX.toggle(); const w = getCurrentWindow(); void w.isFullscreen().then((f) => w.setFullscreen(!f).then(() => setFull(!f))); },
    },
    link("Options", "options", "spark"),
    link("Avancé", "advanced", "key", () => (hasKey ? "Clé Steam" : "")),
    link("Veille et arrêt du PC", "power", "clock"),
    ...(update ? [action("Mettre à jour", "down", update, installUpdate)] : []),
  ];
}
const autostart: Row = {
  label: "Démarrer avec Windows", icon: "full", kind: "toggle", get: (s) => s.autostart,
  change: () => {
    const on = !st().settings.autostart;
    invoke("set_autostart", { on }).then(
      () => { SFX.toggle(); set({ autostart: on }); },
      () => { SFX.edge(); st().showToast(t("Réglage impossible")); },
    );
  },
};

export const advancedRows = (hasKey: boolean, hidden: number): Row[] => [
  link("Tous mes jeux Steam", "steam", "key", () => (hasKey ? "Activé" : "Non")),
  autostart,
  link("Jeux masqués", "hidden", "search", () => (hidden ? String(hidden) : "")),
  action("Ajouter un jeu (.exe)", "play", "Choisir ›", addGame),
];

export function Panel({ id, rows }: { id: QmSub; rows: Row[] }) {
  const settings = useStore((s) => s.settings);
  const [sel, setSel] = useState(0);
  const fields = useRef<(HTMLInputElement | null)[]>([]);
  const latest = useRef({ sel, rows });
  latest.current = { sel, rows };

  useEffect(() => {
    fields.current.forEach((f, i) => { if (f && i !== sel) f.blur(); });
    document.querySelectorAll("#qm .panel .qi")[sel]?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  const act = (i: number, dir: -1 | 1) => {
    const r = latest.current.rows[i]!;
    if (r.kind === "link") { SFX.ok(); st().setQmSub(r.to ?? null); return; }
    if (r.kind === "text" && currentDevice() === "pad") {
      SFX.ok();
      const key = r.key as "name" | "splashText";
      st().openKbd({ title: t(r.label), value: String(st().settings[key]), max: r.max ?? 24, onChange: (v) => set({ [key]: v }) });
      return;
    }
    if (r.kind === "text") {
      const f = fields.current[i];
      if (document.activeElement === f) { SFX.ok(); f?.blur(); } else { SFX.ok(); f?.focus(); }
      return;
    }
    r.change?.(dir);
  };

  useEffect(() => onAction((a) => {
    const s = st();
    if (!s.qmOpen || s.qmSub !== id) return;
    const { sel, rows } = latest.current;
    if (a === "up" || a === "down") {
      const n = moveInRow(sel, rows.length, a === "up" ? -1 : 1);
      if (n === null) return SFX.edge();
      SFX.move();
      setSel(n);
    } else if (a === "left" || a === "right") {
      const k = rows[sel]!.kind;
      if (k === "cycle" || k === "level") act(sel, a === "left" ? -1 : 1);
    } else if (a === "a") {
      act(sel, 1);
    }
  }), [id]);

  return (
    <div className="panel">
      {rows.map((r, i) => {
        const v = r.get(settings);
        return (
          <div key={r.label} className={`qi k-${r.kind}${i === sel ? " sel" : ""}${r.icon ? "" : " sub"}`}
            onMouseEnter={() => { if (currentDevice() === "mouse" && sel !== i) { SFX.move(); setSel(i); } }}
            onClick={() => { setSel(i); act(i, 1); }}>
            {r.icon ? ICONS[r.icon] : <i className="qiDot" />}
            <span>{t(r.label)}</span>
            <span className="val">
              {r.kind === "toggle" && <span className={`sw${v ? " on" : ""}`} />}
              {r.kind === "level" && <span className="vol">{Array.from({ length: 10 }, (_, j) => <i key={j} className={j < Math.round((v as number) * 10) ? "on" : ""} />)}</span>}
              {r.kind === "cycle" && <span className="txt">‹ {t(r.opts?.find((o) => o.v === v)?.label ?? "")} ›</span>}
              {(r.kind === "link" || r.kind === "action") && <span className="txt">{t(String(v))}{r.kind === "link" ? " ›" : ""}</span>}
              {r.kind === "text" && (
                <input ref={(el) => { fields.current[i] = el; }} className="qiField" type="text" spellCheck={false} autoComplete="off"
                  maxLength={r.max} value={String(v)} placeholder={r.placeholder ? t(r.placeholder) : undefined} onFocus={() => setSel(i)}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => set({ [r.key!]: e.target.value })} />
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}
