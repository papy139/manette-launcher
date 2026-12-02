import { invoke } from "@tauri-apps/api/core";
import { CDN } from "./media";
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
  g.customArt ?? (g.steamAppId ? artUrl(g.steamAppId, kind) : (kind === "library_capsule" ? g.epicTall : g.epicWide));

export function resolveArt(appid: string): Promise<Urls> {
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
    (all) => batch.forEach(({ appid, done }) => { const u = all[appid] ?? {}; resolved.set(appid, u); done(u); }),
    () => batch.forEach(({ done }) => done({})),
  );
}

export async function retryArt(appid: string, kind: ArtKind, failed: string): Promise<string | null> {
  const u = (await resolveArt(appid))[kind];
  return u && u !== failed ? u : null;
}
