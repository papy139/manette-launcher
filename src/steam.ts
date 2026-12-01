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
    p = invoke<SteamMeta | null>("get_meta", { appId: appid }).catch(() => null);
    p.then((m) => { if (!m) cache.delete(appid); });
    cache.set(appid, p);
  }
  return p;
}
