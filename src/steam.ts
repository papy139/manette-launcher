import { invoke } from "@tauri-apps/api/core";
import { getLang } from "./i18n";

export interface SteamMeta {
  desc: string;
  dev: string;
  date: string;
  metacritic: number | null;
  shots: string[];
  trailer: string | null;
  controller: "full" | "partial" | null;
  genres?: string[];
  storage?: number | null;
}

const cache = new Map<string, Promise<SteamMeta | null>>();

export function getMeta(appid: string | null): Promise<SteamMeta | null> {
  if (!appid) return Promise.resolve(null);
  const key = `${appid}:${getLang()}`;
  let p = cache.get(key);
  if (!p) {
    p = invoke<SteamMeta | null>("get_meta", { appId: appid, lang: getLang() }).catch(() => {
      cache.delete(key);
      return null;
    });
    cache.set(key, p);
  }
  return p;
}

export function peekMeta(appid: string): Promise<SteamMeta | null> {
  const key = `${appid}:${getLang()}`;
  const p = cache.get(key);
  if (p) return p;
  return invoke<SteamMeta | null>("get_meta", { appId: appid, cachedOnly: true, lang: getLang() }).then(
    (m) => {
      if (m && !cache.has(key)) cache.set(key, Promise.resolve(m));
      return m;
    },
    () => null,
  );
}
