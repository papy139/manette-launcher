/**
 * Le jeu sélectionné colore tout l'écran (docs/DA.md, principe 2) : accent, fond flouté,
 * image du cadre, effet d'ambiance et bande-annonce. Chaque écran appelle `focusGame`.
 */
import { ACCENTS, NEUTRAL, applyAccent, extractAccent, type Accent } from "./accent";
import { setFx } from "./fx";
import { artUrl, retryArt } from "./art";
import { fader, playTrailer, scheduleTrailer, stopTrailer } from "./media";
import { getMeta } from "./steam";
import type { Game } from "./types";

let setBg: (url: string | null) => void = () => {};
let setFrame: (url: string | null) => void = () => {};
let canvas: HTMLCanvasElement | null = null;
let current: Game | null = null;
let metaTimer = 0;

export function initAmbience(bgLayers: HTMLElement[], frameLayers: HTMLElement[], fxCanvas: HTMLCanvasElement): void {
  setBg = fader(bgLayers);
  setFrame = fader(frameLayers);
  canvas = fxCanvas;
}

/** Accent d'un jeu : tiré de sa jaquette verticale (analysée une seule fois). */
export function accentFor(appid: string): Promise<Accent | null> {
  if (ACCENTS.has(appid)) return Promise.resolve(ACCENTS.get(appid) ?? null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous"; // le CDN Steam l'autorise : on peut lire les pixels
    img.onload = () => { const a = extractAccent(img); ACCENTS.set(appid, a); resolve(a); };
    let retried = false;
    img.onerror = () => {
      // adresse classique introuvable : une seconde chance avec la vraie (art.ts)
      if (!retried) { retried = true; void retryArt(appid, "library_capsule", img.src).then((u) => { if (u) img.src = u; else img.onerror?.(new Event("error")); }); return; }
      ACCENTS.set(appid, null);
      resolve(null);
    };
    img.src = artUrl(appid, "library_capsule");
  });
}

/**
 * Sélectionne un jeu. `trailer` : "home" (bande-annonce après 1,2 s d'arrêt), "page" (tout de suite),
 * "none" (pas de vidéo, par exemple pendant que le dé tourne).
 */
export function focusGame(g: Game | null, trailer: "home" | "page" | "none"): void {
  const same = g !== null && g === current;
  current = g;
  clearTimeout(metaTimer);
  const id = g?.steamAppId ?? null;

  if (!same) {
    applyAccent((id && ACCENTS.get(id)) || NEUTRAL);
    const hero = id ? artUrl(id, "library_hero") : null;
    setBg(hero);
    setFrame(hero);
    if (id) {
      void accentFor(id).then((a) => {
        if (current !== g) return; // l'utilisateur est déjà passé à un autre jeu
        applyAccent(a ?? NEUTRAL);
        setFx(id, (a ?? NEUTRAL).css, canvas);
      });
    }
    setFx(id, ((id && ACCENTS.get(id)) || NEUTRAL).css, canvas);
  }

  if (trailer === "none" || !id) { stopTrailer(); return; }
  if (trailer === "page") {
    void getMeta(id).then((m) => { if (current === g) playTrailer(m?.trailer ?? null); });
    return;
  }
  if (same) return; // retour sur le même jeu : la vidéo continue
  stopTrailer(); // l'ancienne s'efface tout de suite (son en 1,2 s)
  // On ne demande les infos à Steam que si la sélection reste au moins 0,5 s sur ce jeu.
  metaTimer = window.setTimeout(() => {
    void getMeta(id).then((m) => { if (current === g) scheduleTrailer(m?.trailer ?? null, 700); });
  }, 500);
}
