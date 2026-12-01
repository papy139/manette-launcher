export interface Game {
  id: number;
  name: string;
  norm: string;
  tags: string;
  finished: boolean;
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
}
