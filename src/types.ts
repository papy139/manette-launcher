export interface Game {
  id: number;
  name: string;
  norm: string;
  tags: string;
  pad: number | null;
  genre: string | null;
  modes: string | null;
  duration: "C" | "M" | "L" | "I" | null;
  pitch: string | null;
  stores: string;
  installed: boolean;
  playtime: number;
  steamAppId: string | null;
  epicAppName: string | null;
  lastPlayed: number | null;
  favorite: boolean;
  epicTall: string | null;
  epicWide: string | null;
  epicDesc: string | null;
  steamTags: string;
  controller: number | null;
  hidden: boolean;
  recent: number | null;
  size: number | null;
  needsUpdate: boolean;
  revPct: number | null;
  revCount: number | null;
  revScore: number | null;
  descriptors: string;
  updateSize: number | null;
  steamModes: string;
  storeGenre: string | null;
  exe: string | null;
  customArt: string | null;
  note: string | null;
  pick: string | null;
  estSize?: number | null;
  durGuess?: boolean;
  egg?: true;
  free?: FreeGame;
}

export interface AchItem {
  api: string;
  name: string;
  desc: string;
  icon: string;
  gray: string;
  hidden: number | boolean;
  at: number | null;
}

export interface AchGame {
  total: number;
  unlocked: number;
  synced: boolean;
  items: AchItem[];
}

export interface AchState {
  games: number;
  unlocked: number;
  total: number;
  synced_at: number;
}

export type ScanStatus = "complete" | "partial" | "unavailable" | "error";

export interface ScanSource {
  source: string;
  status: ScanStatus;
  detail?: string;
}

export interface ScanOutcome {
  changed: boolean;
  sources: ScanSource[];
  warnings: string[];
  error?: string;
}

export interface FreeGame {
  store: "Epic" | "Steam";
  title: string;
  slug: string;
  wide: string | null;
  tall: string | null;
  from: string;
  until: string;
  now: boolean;
  dlc: boolean;
  owned: boolean;
  base: string | null;
  baseId: string | null;
  baseOwned: boolean;
  desc: string;
  appid: string | null;
}
