import { invoke } from "@tauri-apps/api/core";

export interface SteamMeta {
  desc: string;
  dev: string;
  date: string;
  metacritic: number | null;
  shots: string[];
  trailer: string | null;
  controller: "full" | "partial" | null;
  genres?: string[];
}

const cache = new Map<string, Promise<SteamMeta | null>>();

export function getMeta(appid: string | null): Promise<SteamMeta | null> {
  if (!appid) return Promise.resolve(null);
  let p = cache.get(appid);
  if (!p) {
    p = invoke<SteamMeta | null>("get_meta", { appId: appid }).catch(() => { cache.delete(appid); return null; });
    cache.set(appid, p);
  }
  return p;
}

export function peekMeta(appid: string): Promise<SteamMeta | null> {
  const p = cache.get(appid);
  if (p) return p;
  return invoke<SteamMeta | null>("get_meta", { appId: appid, cachedOnly: true }).then((m) => {
    if (m && !cache.has(appid)) cache.set(appid, Promise.resolve(m));
    return m;
  }, () => null);
}
