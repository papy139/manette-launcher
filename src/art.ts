import { invoke } from "@tauri-apps/api/core";
import { getLang } from "./i18n";
import { CDN } from "./media";
import { reloadGamesLater } from "./store";
import type { Game } from "./types";

export type ArtKind = "library_capsule" | "header" | "library_hero";
type Urls = Partial<Record<ArtKind, string>>;
const PLAIN: Record<ArtKind, string> = { library_capsule: "library_600x900.jpg", header: "header.jpg", library_hero: "library_hero.jpg" };

const known = new Map<string, Promise<Urls>>();
const resolved = new Map<string, Urls>();
let queue: { appid: string; done: (u: Urls) => void }[] = [];
let timer = 0;

export const artUrl = (appid: string, kind: ArtKind): string => resolved.get(appid)?.[kind] ?? CDN(appid) + PLAIN[kind];

export const gameArt = (g: Game, kind: ArtKind): string | null =>
  g.customArt ?? (g.steamAppId ? artUrl(g.steamAppId, kind) : kind === "library_capsule" ? g.epicTall : g.epicWide);

function resolveArt(appid: string): Promise<Urls> {
  let p = known.get(appid);
  if (!p) {
    p = new Promise<Urls>((done) => queue.push({ appid, done }));
    known.set(appid, p);
    clearTimeout(timer);
    timer = window.setTimeout(flush, 150);
  }
  return p;
}

function flush(): void {
  const batch = queue.splice(0, 100);
  if (queue.length) timer = window.setTimeout(flush, 150);
  invoke<Record<string, Urls>>("steam_assets", { appids: batch.map((b) => b.appid) }).then(
    (all) =>
      batch.forEach(({ appid, done }) => {
        const u = all[appid] ?? {};
        resolved.set(appid, u);
        done(u);
      }),
    () => batch.forEach(({ done }) => done({})),
  );
}

export async function retryArt(appid: string, kind: ArtKind, failed: string): Promise<string | null> {
  const u = (await resolveArt(appid))[kind];
  return u && u !== failed ? u : null;
}

const fallbacks = new Map<string, Promise<string | null>>();
/** Jaquette de secours (SteamGridDB) quand l'image officielle est introuvable. */
export function fallbackArt(gameId: number, kind: ArtKind): Promise<string | null> {
  const key = `${gameId}:${kind}`;
  let p = fallbacks.get(key);
  if (!p) {
    p = invoke<string | null>("art_fallback", { gameId, kind }).catch(() => null);
    fallbacks.set(key, p);
  }
  return p;
}

let artStarted = false;
let infoStarted = false;
export const findInfo = async () => {
  if (infoStarted) return;
  infoStarted = true;
  try {
    for (let n = 1, k = 0; n > 0 && k < 500; k++) {
      n = await invoke<number>("steam_info_batch");
      if (n && k % 10 === 9) reloadGamesLater();
    }
    for (let n = 1, k = 0; n > 0 && k < 500; k++) n = await invoke<number>("est_size_batch");
    reloadGamesLater(0);
  } catch (e) {
    console.warn("Infos Steam :", e);
  } finally {
    infoStarted = false;
  }
};

export const findArt = async () => {
  if (artStarted) return;
  artStarted = true;
  try {
    let any = false;
    for (let left = 1, k = 0; left > 0 && k < 500; k++) {
      const [found, rest] = await invoke<[number, number]>("art_batch");
      if (found) reloadGamesLater();
      any ||= found > 0;
      left = rest;
    }
    // Fiches manquantes : descriptions Epic réduites au titre et jeux sans aucune info, via IGDB.
    for (let n = 1, k = 0; n > 0 && k < 300; k++) {
      n = await invoke<number>("meta_batch");
      if (n && k % 5 === 4) reloadGamesLater();
    }
    if (any) void findInfo();
  } catch (e) {
    console.warn("Jaquettes :", e);
  } finally {
    artStarted = false;
  }
};

export const findXbox = () =>
  invoke<number>("xbox_meta_batch", { lang: getLang() }).then(
    (n) => {
      if (n) reloadGamesLater();
    },
    (e: unknown) => console.warn("Xbox :", e),
  );
export const findSizes = () =>
  invoke<number>("sizes_batch").then(
    (n) => {
      if (n) reloadGamesLater();
    },
    (e: unknown) => console.warn("Tailles :", e),
  );
