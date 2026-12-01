/**
 * État global de l'app (Zustand) : la bibliothèque, l'écran affiché, les réglages, les messages.
 * La navigation fine (quelle carte est sélectionnée) reste dans chaque écran.
 */
import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import type { Device } from "./input";
import type { Game } from "./types";

export type Screen = "home" | "lib" | "page";
export interface Settings {
  music: boolean; ui: boolean; fx: boolean; volume: number;
  /** Profil : pseudo (vide = pas encore choisi) et avatar (appid Steam d'un jeu, "photo" = photo
   *  importée, null = initiale). La photo importée est gardée ici, carrée, 256 px, en JPEG. */
  name: string; avatar: string | null; photo: string | null;
  /** Écran de chargement au lancement. */
  splash: SplashKind;
}
export type SplashKind = "neon" | "blocs" | "jaquettes" | "aucun";
type Toggle = "music" | "ui" | "fx";
export type QmSub = null | "steam" | "profile";

const SETTINGS_KEY = "launcher-settings";
const DEFAULTS: Settings = { music: true, ui: true, fx: true, volume: 0.8, name: "", avatar: null, photo: null, splash: "neon" };
function loadSettings(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}") };
  } catch {
    return DEFAULTS; // réglages illisibles : on repart des valeurs par défaut
  }
}
const save = (s: Settings) => localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));

interface State {
  games: Game[];
  screen: Screen;
  from: "home" | "lib";
  pageGameId: number | null;
  device: Device;
  qmOpen: boolean;
  /** Panneau ouvert dans le menu rapide (B le ferme avant le menu). */
  qmSub: QmSub;
  settings: Settings;
  /** Incrémenté pour rejouer l'écran de chargement (aperçu depuis les paramètres). */
  splashReplay: number;
  toast: { text: string; icon?: string; at: number } | null;
  setGames: (g: Game[]) => void;
  setScreen: (s: "home" | "lib") => void;
  openPage: (id: number, from: "home" | "lib") => void;
  closePage: () => void;
  setDevice: (d: Device) => void;
  setQm: (open: boolean) => void;
  setQmSub: (sub: QmSub) => void;
  setProfile: (p: Partial<Pick<Settings, "name" | "avatar" | "photo">>) => void;
  setSplash: (k: SplashKind) => void;
  toggleSetting: (k: Toggle) => void;
  setVolume: (v: number) => void;
  showToast: (text: string, icon?: string) => void;
  setFinished: (id: number, v: boolean) => void;
}

export const useStore = create<State>((set) => ({
  games: [],
  screen: "home",
  from: "home",
  pageGameId: null,
  device: "keys",
  qmOpen: false,
  qmSub: null,
  settings: loadSettings(),
  splashReplay: 0,
  toast: null,
  setGames: (games) => set({ games }),
  setScreen: (screen) => set({ screen }),
  openPage: (id, from) => set({ screen: "page", pageGameId: id, from }),
  closePage: () => set((s) => ({ screen: s.from })),
  setDevice: (device) => set({ device }),
  setQm: (qmOpen) => set({ qmOpen, qmSub: null }),
  setQmSub: (qmSub) => set({ qmSub }),
  setProfile: (p) => set((s) => { const settings = { ...s.settings, ...p }; save(settings); return { settings }; }),
  setSplash: (splash) => set((s) => { const settings = { ...s.settings, splash }; save(settings); return { settings, splashReplay: s.splashReplay + 1 }; }),
  toggleSetting: (k) => set((s) => { const settings = { ...s.settings, [k]: !s.settings[k] }; save(settings); return { settings }; }),
  setVolume: (v) => set((s) => { const settings = { ...s.settings, volume: Math.round(Math.min(1, Math.max(0, v)) * 10) / 10 }; save(settings); return { settings }; }),
  showToast: (text, icon) => set({ toast: { text, icon, at: Date.now() } }),
  setFinished: (id, v) => set((s) => ({ games: s.games.map((g) => (g.id === id ? { ...g, finished: v } : g)) })),
}));

/** (Re)charge toute la bibliothèque depuis Rust. */
export const loadGames = (): Promise<void> => invoke<Game[]>("get_games").then(useStore.getState().setGames);
