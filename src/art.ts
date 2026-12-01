/**
 * Adresses des images Steam d'un jeu. On essaie d'abord l'adresse classique ; si elle échoue
 * (jeux récents : dossier au nom de hachage, vieux jeux : portrait.png…), on demande les vraies
 * adresses à Steam (commande Rust `steam_assets`, par lots) et on les retient pour la session.
 */
import { invoke } from "@tauri-apps/api/core";
import { CDN } from "./media";

export type ArtKind = "library_capsule" | "header" | "library_hero";
type Urls = Partial<Record<ArtKind, string>>;
const PLAIN: Record<ArtKind, string> = { library_capsule: "library_600x900.jpg", header: "header.jpg", library_hero: "library_hero.jpg" };

const known = new Map<string, Promise<Urls>>(); // appid -> adresses connues de Steam
const resolved = new Map<string, Urls>();
let queue: { appid: string; done: (u: Urls) => void }[] = [];
let timer = 0;

/** Adresse à utiliser maintenant : la vraie si on la connaît déjà, sinon la classique. */
export const artUrl = (appid: string, kind: ArtKind): string => resolved.get(appid)?.[kind] ?? CDN(appid) + PLAIN[kind];

/** Vraies adresses des images d'un jeu (appels regroupés pendant 150 ms, 100 jeux max par appel). */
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
    () => batch.forEach(({ done }) => done({})), // hors ligne : pas d'image, on n'insiste pas
  );
}

/**
 * Pour un `onError` d'image : renvoie la vraie adresse si elle diffère de celle qui a échoué,
 * sinon null (l'appelant affiche alors la jaquette par défaut).
 */
export async function retryArt(appid: string, kind: ArtKind, failed: string): Promise<string | null> {
  const u = (await resolveArt(appid))[kind];
  return u && u !== failed ? u : null;
}
