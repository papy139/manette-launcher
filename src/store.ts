import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import type { Device } from "./input";
import { defaultLang, setLang, type Lang } from "./i18n";
import { complete, isAdult } from "./rails";
import type { Game } from "./types";

export type Section = "home" | "lib" | "fav" | "rand";
export type Screen = Section | "page";
export interface Settings {
  music: boolean; ui: boolean; fx: boolean; volume: number;
  name: string; avatar: string | null; photo: string | null;
  splash: SplashKind;
  sfxPack: SfxPack;
  font: FontKind;
  clock24: boolean;
  showRecent: boolean;
  gfx: "auto" | Gfx;
  onboarded: boolean;
  hideAdult: boolean;
  showEpicFree: boolean;
  optsV: number;
  lang: Lang;
  autostart: boolean;
  bgm: boolean;
  volTrailer: number;
  volUi: number;
  volBgm: number;
  libSort: number;
  libPlatform: number;
  libMood: number;
  libPad: number;
  randPool: number;
  randMood: number;
  vibration: boolean;
  vibPower: number;
  theme: string;
  randHistory: number[];
  igdbTip: boolean;
}
export type Gfx = "eco" | "mid" | "ultra";
export type SfxPack = "neon" | "doux" | "retro" | "cristal" | "bulle";
export type FontKind = "neon" | "sport" | "systeme" | "terminal";
export type SplashKind = "jaquettes" | "mosaique" | "retour" | "console" | "manette" | "aucun";
type Toggle = "music" | "ui" | "fx";
export type QmSub = null | "profile" | "avatar" | "sound" | "display" | "graphics" | "region" | "sounds" | "vibration" | "advanced" | "steam" | "igdb" | "options" | "power" | "hidden";
export const QM_PARENT: Partial<Record<NonNullable<QmSub>, QmSub>> = { avatar: "profile", sounds: "sound", vibration: "sound", graphics: "display", options: "display", steam: "advanced", igdb: "advanced", hidden: "advanced" };

export interface KbdRequest { title: string; value: string; max: number; onChange: (v: string) => void; onDone?: (v: string) => void }

const SETTINGS_KEY = "launcher-settings";
const split = (all: Game[], hideAdult: boolean) => ({
  allGames: all,
  games: all.filter((g) => !g.hidden && !(hideAdult && isAdult(g))),
  hiddenGames: all.filter((g) => g.hidden),
});
const DEFAULTS: Settings = { music: true, ui: true, fx: true, volume: 0.8, name: "", avatar: null, photo: null, splash: "jaquettes", sfxPack: "neon", font: "neon", clock24: true, bgm: true, volTrailer: 1, volUi: 1, volBgm: 0.5, libSort: 0, libPlatform: 0, libMood: 0, libPad: 0, randPool: 0, randMood: 0, randHistory: [], igdbTip: false, vibration: true, vibPower: 0.5, theme: "auto", autostart: false, showRecent: true, gfx: "auto", onboarded: false, hideAdult: false, showEpicFree: true, optsV: 1, lang: defaultLang() };
function loadSettings(): Settings {
  try {
    const saved = localStorage.getItem(SETTINGS_KEY);
    const s: Settings = { ...DEFAULTS, onboarded: saved !== null, ...JSON.parse(saved ?? "{}") };
    if (s.optsV !== 1) Object.assign(s, { showRecent: true, optsV: 1 });
    if ((s.splash as string) === "neon" || (s.splash as string) === "blocs") s.splash = "jaquettes";
    setLang(s.lang);
    return s;
  } catch {
    return DEFAULTS;
  }
}
const save = (s: Settings) => localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));

interface State {
  games: Game[];
  hiddenGames: Game[];
  allGames: Game[];
  screen: Screen;
  autoGfx: Gfx;
  asleep: boolean;
  from: Section;
  pageGameId: number | null;
  device: Device;
  qmOpen: boolean;
  qmSub: QmSub;
  confirm: Game | null;
  search: boolean;
  libAdd: boolean;
  pageEdit: number | null;
  kbd: KbdRequest | null;
  openKbd: (r: KbdRequest) => void;
  closeKbd: () => void;
  dice: Game | null;
  wheel: { strip: Game[]; win: number; total: number; gold?: number[]; golden?: boolean } | null;
  pageDice: boolean;
  reader: boolean;
  settings: Settings;
  splashReplay: number;
  update: string | null;
  updNotes: string[];
  updOpen: boolean;
  setUpdate: (v: string | null) => void;
  toast: { text: string; icon?: string; at: number } | null;
  setGames: (g: Game[]) => void;
  setScreen: (s: Section) => void;
  openPage: (id: number, from: Section, dice?: boolean) => void;
  closePage: () => void;
  setDevice: (d: Device) => void;
  setQm: (open: boolean) => void;
  setQmSub: (sub: QmSub) => void;
  setConfirm: (g: Game | null) => void;
  setSearch: (open: boolean) => void;
  setDice: (g: Game | null) => void;
  setWheel: (w: { strip: Game[]; win: number; total: number; gold?: number[]; golden?: boolean } | null) => void;
  setReader: (open: boolean) => void;
  setProfile: (p: Partial<Pick<Settings, "name" | "avatar" | "photo">>) => void;
  setSplash: (k: SplashKind) => void;
  setOpt: (p: Partial<Settings>) => void;
  toggleSetting: (k: Toggle) => void;
  setVolume: (v: number) => void;
  showToast: (text: string, icon?: string) => void;
  setFavorite: (id: number, v: boolean) => void;
}

export const useStore = create<State>((set) => ({
  games: [],
  hiddenGames: [],
  allGames: [],
  screen: "home",
  from: "home",
  pageGameId: null,
  device: "keys",
  qmOpen: false,
  qmSub: null,
  confirm: null,
  search: false,
  libAdd: false,
  pageEdit: null,
  dice: null,
  wheel: null,
  pageDice: false,
  reader: false,
  settings: loadSettings(),
  splashReplay: 0,
  update: null,
  updNotes: [],
  updOpen: false,
  setUpdate: (update) => set({ update }),
  toast: null,
  autoGfx: "mid",
  asleep: false,
  setGames: (all) => set((s) => split(all.map(complete), s.settings.hideAdult)),
  setScreen: (screen) => set({ screen }),
  openPage: (id, from, dice = false) => set({ screen: "page", pageGameId: id, from, pageDice: dice }),
  closePage: () => set((s) => ({ screen: s.from, pageDice: false, reader: false })),
  setDevice: (device) => set({ device }),
  setQm: (qmOpen) => set({ qmOpen, qmSub: null }),
  setQmSub: (qmSub) => set({ qmSub }),
  setConfirm: (confirm) => set({ confirm }),
  setSearch: (search) => set({ search }),
  kbd: null,
  openKbd: (kbd) => set({ kbd }),
  closeKbd: () => set({ kbd: null }),
  setDice: (dice) => set({ dice }),
  setWheel: (wheel) => set({ wheel }),
  setReader: (reader) => set({ reader }),
  setProfile: (p) => set((s) => { const settings = { ...s.settings, ...p }; save(settings); return { settings }; }),
  setOpt: (p) => set((s) => {
    const settings = { ...s.settings, ...p };
    save(settings);
    if (p.lang) setLang(p.lang);
    return "hideAdult" in p ? { settings, ...split(s.allGames, settings.hideAdult) } : { settings };
  }),
  setSplash: (splash) => set((s) => { const settings = { ...s.settings, splash }; save(settings); return { settings, splashReplay: s.splashReplay + 1 }; }),
  toggleSetting: (k) => set((s) => { const settings = { ...s.settings, [k]: !s.settings[k] }; save(settings); return { settings }; }),
  setVolume: (v) => set((s) => { const settings = { ...s.settings, volume: Math.round(Math.min(1, Math.max(0, v)) * 10) / 10 }; save(settings); return { settings }; }),
  showToast: (text, icon) => set({ toast: { text, icon, at: Date.now() } }),
  setFavorite: (id, v) => set((s) => ({ games: s.games.map((g) => (g.id === id ? { ...g, favorite: v } : g)) })),
}));

export const loadGames = (): Promise<void> => invoke<Game[]>("get_games").then(useStore.getState().setGames);
