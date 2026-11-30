/**
 * Infos Steam d'un jeu (commande Rust `get_meta`, cache SQLite côté Rust).
 * Ici : un petit cache en mémoire, et une seule demande à la fois par jeu.
 */
import { invoke } from "@tauri-apps/api/core";

/** Miroir de `meta::SteamMeta` côté Rust. */
export interface SteamMeta {
  desc: string;
  dev: string;
  date: string;
  metacritic: number | null;
  shots: string[];
  trailer: string | null;
  controller: "full" | "partial" | null;
}

const cache = new Map<string, Promise<SteamMeta | null>>();

/** Infos du jeu, ou null (pas d'appid, Steam injoignable, jeu retiré du magasin). */
export function getMeta(appid: string | null): Promise<SteamMeta | null> {
  if (!appid) return Promise.resolve(null);
  let p = cache.get(appid);
  if (!p) {
    p = invoke<SteamMeta | null>("get_meta", { appId: appid }).catch(() => null);
    p.then((m) => { if (!m) cache.delete(appid); }); // un échec pourra être retenté plus tard
    cache.set(appid, p);
  }
  return p;
}
