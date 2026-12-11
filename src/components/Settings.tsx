import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { THEMES } from "../accent";
import { useEffect, useRef } from "react";
import { useKept } from "../kept";
import { ICONS, type IconName } from "../icons";
import { currentDevice, getInputScope, onAction } from "../input";
import { moveInRow } from "../nav";
import { rumble, SFX, SFX_PACKS } from "../sfx";
import { loadGames, overlayOpen, useStore, type FontKind, type QmSub, type Section, type Settings } from "../store";
import type { Game } from "../types";
import { SPLASHES } from "./Splash";
import { locale, t } from "../i18n";
import { GameArt } from "./Cover";
import { LABELS } from "./Stores";
import { isAdult } from "../rails";
import { ask } from "./Ask";
import { gfxLevel, gpuName } from "../gfx";
import { findArt } from "../art";
import { track } from "../telemetry";

export const FONTS: Record<FontKind, { label: string; display: string; text: string }> = {
  neon: { label: "Par défaut", display: "'Unbounded', sans-serif", text: "'Chakra Petch', sans-serif" },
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
  show?: (s: Settings) => boolean;
  game?: Game;
}

const st = () => useStore.getState();
const GFX = { eco: "Éco", mid: "Moyenne", ultra: "Ultra" };
const set = (p: Partial<Settings>) => st().setOpt(p);
const toggle = (label: string, key: keyof Settings, icon?: IconName): Row => ({
  label,
  icon,
  kind: "toggle",
  get: (s) => s[key],
  change: () => {
    SFX.toggle();
    set({ [key]: !st().settings[key] });
  },
});
const level = (label: string, key: keyof Settings, icon?: IconName): Row => ({
  label,
  icon,
  kind: "level",
  get: (s) => s[key],
  change: (d) => {
    set({ [key]: Math.round(Math.min(1, Math.max(0, (st().settings[key] as number) + d * 0.1)) * 10) / 10 });
    SFX.toggle();
  },
});
const cycle = (label: string, key: keyof Settings, opts: { v: Val; label: string }[], icon?: IconName, after?: () => void): Row => ({
  label,
  icon,
  kind: "cycle",
  get: (s) => s[key],
  opts,
  change: (d) => {
    const i = opts.findIndex((o) => o.v === st().settings[key]);
    const v = opts[(i + d + opts.length) % opts.length]!.v;
    if (key === "splash") st().setSplash(v as Settings["splash"]);
    else set({ [key]: v });
    (after ?? SFX.toggle)();
  },
});
const text = (label: string, key: "name", placeholder: string, max: number, icon?: IconName): Row => ({
  label,
  icon,
  kind: "text",
  get: (s) => s[key],
  key,
  placeholder,
  max,
});
const link = (label: string, to: QmSub, icon?: IconName, get: (s: Settings) => Val = () => ""): Row => ({ label, icon, kind: "link", to, get });
const action = (label: string, icon: IconName, value: string, run: () => void): Row => ({ label, icon, kind: "action", get: () => value, change: run });

export const addGame = () => {
  SFX.ok();
  invoke<number | null>("add_game_exe").then(
    async (id) => {
      if (!id) return;
      track("action", "add_game");
      await loadGames();
      const s = st();
      s.setQm(false);
      useStore.setState({ pageEdit: id });
      s.openPage(id, s.screen === "page" ? s.from : (s.screen as Section));
      await findArt();
      const g = st().allGames.find((x) => x.id === id);
      if (!g || g.steamAppId || g.pick || st().settings.igdbTip) return;
      st().setOpt({ igdbTip: true });
      if (!(await invoke<boolean>("igdb_key_status").catch(() => true)))
        st().showToast(t("Astuce : une clé IGDB (Paramètres › Avancé) aide à trouver les jeux absents de Steam"));
    },
    () => st().showToast(t("Impossible d'ajouter ce jeu")),
  );
};
const installUpdate = () => {
  SFX.ok();
  st().setQm(false);
  useStore.setState({ updOpen: true });
};

const power = (what: string, label: string, verb: string) => {
  SFX.toggle();
  ask({
    title: t(label),
    text: t("Veux-tu vraiment {action} ?", { action: t(verb) }),
    yes: t(label),
    onYes: () => invoke("power", { action: what }).catch(() => st().showToast(t("Action impossible"))),
  });
};

export const hiddenRows = (games: Game[]): Row[] =>
  games.length
    ? games.map((g) => ({
        ...action(g.name, "search", "›", () => {
          if (st().settings.hideAdult && isAdult(g)) {
            SFX.edge();
            return st().showToast(t("Fiche NSFW bloquée : active « Jeux NSFW » dans Paramètres › Options"));
          }
          SFX.ok();
          st().setQm(false);
          st().openPage(g.id, st().screen === "page" ? st().from : (st().screen as Section));
        }),
        game: g,
      }))
    : [{ label: "Aucun jeu masqué", kind: "action", get: () => "" }];

const when = (show: (s: Settings) => boolean, r: Row): Row => ({ ...r, show });

export const PANELS: Record<"profile" | "sound" | "sounds" | "vibration" | "display" | "graphics" | "options" | "region" | "power", Row[]> = {
  profile: [text("Pseudo", "name", "Joueur", 20, "solo"), link("Avatar", "avatar", "photo")],
  sound: [link("Sons", "sounds", "vol"), link("Vibration", "vibration", "pad", (s) => (s.vibration ? "Activé" : "Non"))],
  sounds: [
    level("Volume général", "volume", "vol"),
    toggle("Son des bandes-annonces", "music", "music"),
    when((s) => s.music, level("Volume des bandes-annonces", "volTrailer")),
    toggle("Musique d'ambiance", "bgm", "music"),
    when((s) => s.bgm, level("Volume de la musique", "volBgm")),
    toggle("Sons d'interface", "ui", "click"),
    when((s) => s.ui, level("Volume de l'interface", "volUi")),
    when(
      (s) => s.ui,
      cycle(
        "Sons de navigation",
        "sfxPack",
        Object.entries(SFX_PACKS).map(([v, p]) => ({ v, label: p.label })),
        undefined,
        () => SFX.ok(),
      ),
    ),
  ],
  vibration: [
    toggle("Vibrations de la manette", "vibration", "pad"),
    when((s) => s.vibration, {
      ...level("Puissance des vibrations", "vibPower"),
      change: (d) => {
        set({ vibPower: Math.round(Math.min(1, Math.max(0.1, st().settings.vibPower + d * 0.1)) * 10) / 10 });
        rumble(160, 0.35, 0.35);
      },
    }),
  ],
  options: [
    toggle("Jeux gratuits", "showEpicFree", "play"),
    toggle("Jeux récents", "showRecent", "down"),
    {
      label: "Jeux NSFW",
      icon: "search",
      kind: "toggle",
      get: (s) => !s.hideAdult,
      change: () => {
        SFX.toggle();
        set({ hideAdult: !st().settings.hideAdult });
      },
    },
  ],
  power: [
    action("Mettre en veille", "clock", "", () => power("sleep", "Mettre en veille", "mettre le PC en veille")),
    action("Redémarrer", "full", "", () => power("restart", "Redémarrer", "redémarrer le PC")),
    action("Éteindre", "full", "", () => power("off", "Éteindre", "éteindre le PC")),
  ],
  display: [link("Graphique", "graphics", "brush"), link("Options", "options", "spark")],
  graphics: [
    cycle(
      "Effet de lancement",
      "splash",
      SPLASHES.map((s) => ({ v: s.k, label: s.label })),
      "play",
    ),
    toggle("Effets d'ambiance", "fx", "spark"),
    cycle(
      "Qualité graphique",
      "gfx",
      [
        {
          v: "auto",
          get label() {
            return `${t("Auto")} (${t(GFX[st().autoGfx])})`;
          },
        },
        { v: "eco", label: GFX.eco },
        { v: "mid", label: GFX.mid },
        { v: "ultra", label: GFX.ultra },
      ],
      "play",
    ),
    cycle(
      "Couleur",
      "theme",
      THEMES.map((t) => ({ v: t.v, label: t.label })),
      "brush",
    ),
    cycle(
      "Police",
      "font",
      Object.entries(FONTS).map(([v, f]) => ({ v, label: f.label })),
      "font",
    ),
    cycle(
      "Taille de l'interface",
      "uiScale",
      [
        { v: 0.9, label: "90 %" },
        { v: 1, label: "100 %" },
        { v: 1.15, label: "115 %" },
      ],
      "brush",
    ),
    toggle("Réduire les animations", "reduceMotion", "play"),
    toggle("Statistiques d'usage (anonymes)", "telemetry", "spark"),
    toggle("Boucler les menus", "loopMenus", "sort"),
  ],
  region: [
    cycle(
      "Langue",
      "lang",
      [
        { v: "fr", label: "Français" },
        { v: "en", label: "English" },
      ],
      "online",
    ),
    cycle(
      "Heure",
      "clock24",
      [
        { v: true, label: "24 h" },
        { v: false, label: "12 h" },
      ],
      "clock",
    ),
  ],
};

export function mainRows(full: boolean, setFull: (f: boolean) => void, update: string | null): Row[] {
  return [
    link("Profil", "profile", "solo", (s) => s.name || "Joueur"),
    link("Son et vibration", "sound", "vol"),
    link("Affichage", "display", "brush"),
    link("Langue et région", "region", "online"),
    link("Avancé", "advanced", "key"),
    {
      label: "Plein écran",
      icon: "full",
      kind: "toggle",
      get: () => full,
      change: () => {
        SFX.toggle();
        const w = getCurrentWindow();
        w.isFullscreen()
          .then((f) => w.setFullscreen(!f).then(() => setFull(!f)))
          .catch(() => st().showToast(t("Réglage impossible")));
      },
    },
    link("Veille et arrêt du PC", "power", "clock"),
    ...(update ? [action("Mettre à jour", "down", update, installUpdate)] : []),
  ];
}
const autostart: Row = {
  label: "Démarrer avec Windows",
  icon: "full",
  kind: "toggle",
  get: (s) => s.autostart,
  change: () => {
    const on = !st().settings.autostart;
    invoke("set_autostart", { on }).then(
      () => {
        SFX.toggle();
        set({ autostart: on });
      },
      () => {
        SFX.edge();
        st().showToast(t("Réglage impossible"));
      },
    );
  },
};

const PERF_MS = 8000;
let perf: [string, () => string][] = [];
const testPerf = () => {
  SFX.ok();
  const from = st().screen;
  st().setQm(false);
  st().showToast(t("Mesure en cours, 8 secondes…"));
  let frames = 0;
  const t0 = performance.now();
  const count = () => {
    frames++;
    if (performance.now() - t0 < PERF_MS) requestAnimationFrame(count);
  };
  requestAnimationFrame(count);
  void invoke<[number, number]>("perf_usage", { ms: PERF_MS })
    .catch(() => null)
    .then((u) => {
      const gpu = gpuName();
      perf = [
        ["Fluidité", () => `${Math.round(frames / (PERF_MS / 1000))} ${t("i/s")}`],
        ...(u
          ? ([
              ["Processeur", () => `${u[0].toLocaleString(locale(), { maximumFractionDigits: 1 })} %`],
              ["Mémoire", () => `${Math.round(u[1] / 1048576)} ${t("Mo")}`],
            ] as [string, () => string][])
          : []),
        [
          "Carte graphique",
          () =>
            !gpu
              ? t("inconnue")
              : /basic render|swiftshader|llvmpipe/i.test(gpu)
                ? t("Non utilisée")
                : gpu.replace(/^ANGLE \([^,]*, (.*?)( \(0x[0-9a-f]+\))? Direct3D.*$/i, "$1").replace(/^(NVIDIA|AMD|Intel\(R\)) /i, ""),
        ],
        ["Qualité graphique", () => t(GFX[gfxLevel()])],
      ];
      const s = st();
      if (s.screen !== from || s.asleep || !document.hasFocus() || overlayOpen(s) || getInputScope() !== null)
        return s.showToast(t("Test terminé : résultats dans Paramètres › Avancé"));
      SFX.ok();
      s.setQm(true);
      s.setQmSub("advanced");
    });
};

const keyState = (ok: boolean) => (ok ? "Activé" : "Non");

export const keysRows = (hasKey: boolean, hasIgdb: boolean, hasSgdb: boolean, hasItch: boolean): Row[] => [
  link("Steam API", "steam", "key", () => keyState(hasKey)),
  link("IGDB API", "igdb", "key", () => keyState(hasIgdb)),
  link("SteamGridDB", "sgdb", "key", () => keyState(hasSgdb)),
  link("itch.io", "itch", "key", () => keyState(hasItch)),
];

export const advancedRows = (hasKey: boolean, hasIgdb: boolean, hasSgdb: boolean, hasItch: boolean, hidden: number): Row[] => [
  link("Clés API", "keys", "key", () => [hasKey, hasIgdb, hasSgdb, hasItch].filter(Boolean).length + "/4"),
  autostart,
  link("Jeux masqués", "hidden", "search", () => (hidden ? String(hidden) : "")),
  action("Ajouter un jeu (.exe)", "play", "Choisir ›", addGame),
  action("Tester les performances", "spark", "Lancer ›", testPerf),
  ...perf.map(([label, get]): Row => ({ label, kind: "action", get })),
];

export function Panel({ id, rows: all }: { id: QmSub; rows: Row[] }) {
  const settings = useStore((s) => s.settings);
  const rows = all.filter((r) => !r.show || r.show(settings));
  const [kept, setSel] = useKept(`panel.${id}`, 0);
  const sel = Math.min(kept, Math.max(0, rows.length - 1));
  const latest = useRef({ sel, rows });
  latest.current = { sel, rows };

  useEffect(() => {
    document.querySelectorAll("#qm .panel .qi")[sel]?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  useEffect(
    () =>
      document
        .getElementById("qm")
        ?.getAnimations()
        .forEach((a) => {
          if ((a as CSSAnimation).animationName === "scrollHint") {
            a.cancel();
            a.play();
          }
        }),
    [rows.length],
  );

  const act = (i: number, dir: -1 | 1) => {
    const r = latest.current.rows[i];
    if (!r) return;
    if (r.kind === "link") {
      SFX.ok();
      st().setQmSub(r.to ?? null);
      return;
    }
    if (r.kind === "text") {
      SFX.ok();
      const key = r.key as "name";
      st().openKbd({ title: r.label, value: String(st().settings[key]), max: r.max ?? 24, onChange: (v) => set({ [key]: v }) });
      return;
    }
    r.change?.(dir);
  };

  useEffect(
    () =>
      onAction((a) => {
        const s = st();
        if (!s.qmOpen || s.qmSub !== id) return;
        const { rows } = latest.current;
        const sel = Math.min(latest.current.sel, rows.length - 1);
        if (a === "up" || a === "down") {
          const n = moveInRow(sel, rows.length, a === "up" ? -1 : 1, st().settings.loopMenus);
          if (n === null) return SFX.edge();
          SFX.move();
          setSel(n);
        } else if (a === "left" || a === "right") {
          const k = rows[sel]?.kind;
          if (k === "cycle" || k === "level") act(sel, a === "left" ? -1 : 1);
        } else if (a === "a") {
          act(sel, 1);
        }
      }),
    [id],
  );

  return (
    <div className="panel">
      {rows.map((r, i) => {
        const v = r.get(settings);
        return (
          <div
            key={r.game?.id ?? r.label}
            className={`qi k-${r.kind}${i === sel ? " sel" : ""}${r.icon ? "" : " sub"}${r.game ? " qiGame" : ""}`}
            onMouseEnter={() => {
              if (currentDevice() === "mouse" && sel !== i) {
                SFX.move();
                setSel(i);
              }
            }}
            onClick={() => {
              setSel(i);
              act(i, 1);
            }}
          >
            {r.game ? (
              <span className="qiArt">{settings.hideAdult && isAdult(r.game) ? <b className="age">18</b> : <GameArt game={r.game} kind="header" />}</span>
            ) : r.icon ? (
              ICONS[r.icon]
            ) : (
              <i className="qiDot" />
            )}
            {r.game ? (
              <span className="qiName">
                <b>{r.game.name}</b>
                <small>
                  {r.game.stores
                    .split(",")
                    .filter(Boolean)
                    .map((s) => t(LABELS[s] ?? s))
                    .join(" · ")}
                </small>
              </span>
            ) : (
              <span>{t(r.label)}</span>
            )}
            <span className="val">
              {r.kind === "toggle" && <span className={`sw${v ? " on" : ""}`} />}
              {r.kind === "level" && (
                <span className="vol">
                  {Array.from({ length: 10 }, (_, j) => (
                    <i key={j} className={j < Math.round((v as number) * 10) ? "on" : ""} />
                  ))}
                </span>
              )}
              {r.kind === "cycle" && <span className="txt">‹ {t(r.opts?.find((o) => o.v === v)?.label ?? "")} ›</span>}
              {(r.kind === "link" || r.kind === "action") && (
                <span className="txt">
                  {t(String(v))}
                  {r.kind === "link" ? " ›" : ""}
                </span>
              )}
              {r.kind === "text" && <span className="txt">{String(v) || (r.placeholder ? t(r.placeholder) : "")} ›</span>}
            </span>
          </div>
        );
      })}
    </div>
  );
}
