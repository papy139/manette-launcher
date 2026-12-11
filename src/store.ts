import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { track } from "./telemetry";
import type { Device } from "./input";
import { defaultLang, setLang, type Lang } from "./i18n";
import { complete, isAdult } from "./rails";
import { gamesFromPayload, type GamesPayload } from "./gamePayload";
import type { Game } from "./types";

export type Section = "home" | "lib" | "fav" | "rand" | "stats";
type Screen = Section | "page";
export interface Settings {
  music: boolean;
  ui: boolean;
  fx: boolean;
  volume: number;
  name: string;
  avatar: string | null;
  photo: string | null;
  splash: SplashKind;
  sfxPack: SfxPack;
  font: FontKind;
  clock24: boolean;
  showRecent: boolean;
  gfx: "auto" | Gfx;
  onboarded: boolean;
  hideAdult: boolean;
  showEpicFree: boolean;
  uiScale: number;
  reduceMotion: boolean;
  loopMenus: boolean;
  optsV: number;
  lang: Lang;
  autostart: boolean;
  bgm: boolean;
  volTrailer: number;
  volUi: number;
  volBgm: number;
  libSort: number;
  libDesc: boolean;
  libStores: string[];
  libKinds: string[];
  libModes: string[];
  libLength: number;
  libPad: number;
  randPool: number;
  randMood: number;
  vibration: boolean;
  vibPower: number;
  theme: string;
  randHistory: number[];
  freeHidden: string[];
  telemetry: boolean;
  igdbTip: boolean;
}
export type Gfx = "eco" | "mid" | "ultra";
export type SfxPack = "neon" | "doux" | "retro" | "cristal" | "bulle";
export type FontKind = "neon" | "sport" | "systeme" | "terminal";
export type SplashKind = "jaquettes" | "mosaique" | "retour" | "console" | "manette" | "aucun";
type Toggle = "music" | "ui" | "fx";
export type QmSub =
  | null
  | "profile"
  | "avatar"
  | "sound"
  | "display"
  | "graphics"
  | "region"
  | "sounds"
  | "vibration"
  | "advanced"
  | "keys"
  | "steam"
  | "igdb"
  | "sgdb"
  | "itch"
  | "options"
  | "power"
  | "hidden";
export const QM_PARENT: Partial<Record<NonNullable<QmSub>, QmSub>> = {
  avatar: "profile",
  sounds: "sound",
  vibration: "sound",
  graphics: "display",
  options: "display",
  steam: "keys",
  igdb: "keys",
  sgdb: "keys",
  itch: "keys",
  keys: "advanced",
  hidden: "advanced",
};

interface KbdRequest {
  title: string;
  value: string;
  max: number;
  onChange: (v: string) => void;
  onDone?: (v: string) => void;
}

const SETTINGS_KEY = "launcher-settings";
const split = (all: Game[], hideAdult: boolean) => ({
  allGames: all,
  games: all.filter((g) => !g.hidden && !(hideAdult && isAdult(g))),
  hiddenGames: all.filter((g) => g.hidden),
});
const DEFAULTS: Settings = {
  music: true,
  ui: true,
  fx: true,
  volume: 0.8,
  name: "",
  avatar: null,
  photo: null,
  splash: "jaquettes",
  sfxPack: "neon",
  font: "neon",
  clock24: true,
  bgm: true,
  volTrailer: 1,
  volUi: 1,
  volBgm: 0.5,
  libSort: 0,
  libDesc: false,
  libStores: [],
  libKinds: [],
  libModes: [],
  libLength: 0,
  libPad: 0,
  randPool: 0,
  randMood: 0,
  randHistory: [],
  freeHidden: [],
  telemetry: true,
  igdbTip: false,
  vibration: true,
  vibPower: 0.5,
  theme: "auto",
  autostart: false,
  showRecent: true,
  gfx: "auto",
  onboarded: false,
  hideAdult: false,
  showEpicFree: true,
  uiScale: 1,
  reduceMotion: false,
  loopMenus: true,
  optsV: 2,
  lang: defaultLang(),
};
function loadSettings(): Settings {
  try {
    const saved = localStorage.getItem(SETTINGS_KEY);
    const s: Settings = { ...DEFAULTS, onboarded: saved !== null, ...JSON.parse(saved ?? "{}") };
    if (!(s.optsV >= 1)) s.showRecent = true;
    if (!(s.optsV >= 2)) Object.assign(s, { libSort: 0, libDesc: false, libStores: [], libKinds: [], libModes: [], libLength: 0, libPad: 0, optsV: 2 });
    // Tout ce qui vient du localStorage est borné : un état corrompu ne doit jamais figer l'app.
    for (const k of ["libStores", "libKinds", "libModes"] as const)
      s[k] = Array.isArray(s[k]) ? s[k].filter((x): x is string => typeof x === "string").slice(0, 20) : [];
    if ((s.splash as string) === "neon" || (s.splash as string) === "blocs") s.splash = "jaquettes";
    s.randHistory = Array.isArray(s.randHistory) ? s.randHistory.filter((x): x is number => typeof x === "number" && Number.isFinite(x)).slice(0, 8) : [];
    s.freeHidden = Array.isArray(s.freeHidden) ? s.freeHidden.filter((x): x is string => typeof x === "string").slice(0, 200) : [];
    s.uiScale = Math.min(1.3, Math.max(0.8, Number(s.uiScale) || 1));
    s.volume = Math.min(1, Math.max(0, Number(s.volume) || 0));
    s.lang = s.lang === "en" ? "en" : "fr";
    // Réécrit les réglages nettoyés : un état corrompu est réparé une fois pour toutes.
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
    } catch {
      // quota dépassé : on continue avec les valeurs nettoyées en mémoire
    }
    setLang(s.lang);
    return s;
  } catch {
    setLang(DEFAULTS.lang);
    return { ...DEFAULTS, onboarded: true };
  }
}
const save = (s: Settings) => {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    console.warn("Réglages non enregistrés");
  }
};

interface State {
  games: Game[];
  hiddenGames: Game[];
  allGames: Game[];
  screen: Screen;
  autoGfx: Gfx;
  asleep: boolean;
  from: Section;
  pageGameId: number | null;
  pageFree: Game | null;
  running: number[];
  launchedAt: Record<number, number>;
  device: Device;
  qmOpen: boolean;
  tabsFocus: boolean;
  qmSub: QmSub;
  confirm: Game | null;
  pickStore: boolean;
  search: boolean;
  searchBack: boolean;
  libAdd: boolean;
  pageEdit: number | null;
  kbd: KbdRequest | null;
  openKbd: (r: KbdRequest) => void;
  closeKbd: () => void;
  wheel: { strip: Game[]; win: number; total: number; gold?: number[]; golden?: boolean } | null;
  pageDice: boolean;
  reader: boolean;
  settings: Settings;
  splashReplay: number;
  update: string | null;
  updNotes: unknown;
  updOpen: boolean;
  setUpdate: (v: string | null) => void;
  toast: { text: string; icon?: string; at: number } | null;
  setGames: (g: Game[]) => void;
  setScreen: (s: Section) => void;
  openPage: (id: number, from: Section, dice?: boolean) => void;
  closePage: () => void;
  openFree: (g: Game) => void;
  setDevice: (d: Device) => void;
  setQm: (open: boolean) => void;
  setTabsFocus: (on: boolean) => void;
  setQmSub: (sub: QmSub) => void;
  setConfirm: (g: Game | null, pickStore?: boolean) => void;
  setSearch: (open: boolean) => void;
  setWheel: (w: { strip: Game[]; win: number; total: number; gold?: number[]; golden?: boolean } | null) => void;
  setReader: (open: boolean) => void;
  setProfile: (p: Partial<Pick<Settings, "name" | "avatar" | "photo">>) => void;
  setSplash: (k: SplashKind) => void;
  setOpt: (p: Partial<Settings>) => void;
  toggleSetting: (k: Toggle) => void;
  setVolume: (v: number) => void;
  showToast: (text: string, icon?: string) => void;
  patchGame: (id: number, p: Partial<Pick<Game, "favorite" | "hidden">>) => void;
}

export const useStore = create<State>((set) => ({
  games: [],
  hiddenGames: [],
  allGames: [],
  screen: "home",
  from: "home",
  pageGameId: null,
  pageFree: null,
  running: [],
  launchedAt: {},
  device: "keys",
  qmOpen: false,
  tabsFocus: false,
  qmSub: null,
  confirm: null,
  pickStore: false,
  search: false,
  searchBack: false,
  libAdd: false,
  pageEdit: null,
  wheel: null,
  pageDice: false,
  reader: false,
  settings: loadSettings(),
  splashReplay: 0,
  update: null,
  updNotes: null,
  updOpen: false,
  setUpdate: (update) => set({ update }),
  toast: null,
  autoGfx: "mid",
  asleep: false,
  setGames: (all) =>
    set((s) => ({
      ...split(all.map(complete), s.settings.hideAdult),
      ...(s.screen === "page" && !s.pageFree && !all.some((g) => g.id === s.pageGameId)
        ? { screen: s.from, pageDice: false, reader: false, searchBack: false }
        : {}),
    })),
  setScreen: (screen) => {
    if (useStore.getState().screen === screen) return;
    track("screen", screen);
    set({ screen, searchBack: false });
  },
  openPage: (id, from, dice = false) => set({ screen: "page", pageGameId: id, pageFree: null, from, pageDice: dice, searchBack: false }),
  openFree: (g) => set({ screen: "page", pageGameId: g.id, pageFree: g, from: "home", pageDice: false, searchBack: false }),
  closePage: () => set((s) => ({ screen: s.from, pageDice: false, reader: false, search: s.searchBack })),
  setDevice: (device) => set({ device }),
  setQm: (qmOpen) => set({ qmOpen, qmSub: null }),
  setTabsFocus: (tabsFocus) => set({ tabsFocus }),
  setQmSub: (qmSub) => set({ qmSub }),
  setConfirm: (confirm, pickStore = false) => set({ confirm, pickStore }),
  setSearch: (search) => {
    if (search) track("action", "search");
    set(search ? { search } : { search, searchBack: false });
  },
  kbd: null,
  openKbd: (kbd) => set({ kbd }),
  closeKbd: () => set({ kbd: null }),
  setWheel: (wheel) => set({ wheel }),
  setReader: (reader) => set({ reader }),
  setProfile: (p) =>
    set((s) => {
      const settings = { ...s.settings, ...p };
      save(settings);
      return { settings };
    }),
  setOpt: (p) =>
    set((s) => {
      const settings = { ...s.settings, ...p };
      save(settings);
      if (p.lang) setLang(p.lang);
      if (!("hideAdult" in p)) return { settings };
      const gone = (g: Game | null | undefined) => !!g && settings.hideAdult && isAdult(g);
      const onPage = s.screen === "page" && gone(s.allGames.find((g) => g.id === s.pageGameId));
      return {
        settings,
        ...split(s.allGames, settings.hideAdult),
        ...(onPage ? { screen: s.from, pageDice: false, reader: false } : {}),
        ...(gone(s.confirm) ? { confirm: null } : {}),
      };
    }),
  setSplash: (splash) =>
    set((s) => {
      const settings = { ...s.settings, splash };
      save(settings);
      return { settings, splashReplay: s.splashReplay + 1 };
    }),
  toggleSetting: (k) =>
    set((s) => {
      const settings = { ...s.settings, [k]: !s.settings[k] };
      save(settings);
      return { settings };
    }),
  setVolume: (v) =>
    set((s) => {
      const settings = { ...s.settings, volume: Math.round(Math.min(1, Math.max(0, v)) * 10) / 10 };
      save(settings);
      return { settings };
    }),
  showToast: (text, icon) => set({ toast: { text, icon, at: Date.now() } }),
  patchGame: (id, p) =>
    set((s) =>
      split(
        s.allGames.map((g) => (g.id === id ? { ...g, ...p } : g)),
        s.settings.hideAdult,
      ),
    ),
}));

export const overlayOpen = (s: State): boolean => !!(s.qmOpen || s.confirm || s.search || s.wheel || s.updOpen);

let loading: Promise<void> | null = null;
let queued: Promise<void> | null = null;
let reloadTimer = 0;
/** Regroupe les rechargements déclenchés par les synchros d'arrière-plan (images, métadonnées, succès). */
export const reloadGamesLater = (delay = 1200): void => {
  if (reloadTimer) clearTimeout(reloadTimer);
  reloadTimer = window.setTimeout(() => {
    reloadTimer = 0;
    void loadGames();
  }, delay);
};

export const loadGames = (): Promise<void> => {
  if (queued) return queued;
  if (loading) {
    const next = () => {
      queued = null;
      return loadGames();
    };
    return (queued = loading.then(next, next));
  }
  loading = invoke<GamesPayload>("get_games")
    .then((payload) => useStore.getState().setGames(gamesFromPayload(payload)))
    .finally(() => {
      loading = null;
    });
  return loading;
};
