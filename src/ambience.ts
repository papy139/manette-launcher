import { ACCENTS, NEUTRAL, applyAccent, extractAccent, type Accent } from "./accent";
import { holdFx, pickFx, setFx, type FxPick } from "./fx";
import { gameArt, retryArt } from "./art";
import { EGG_APPID } from "./components/Cracktro";
import { useStore } from "./store";
import { fader, playTrailer, scheduleTrailer, stopTrailer } from "./media";
import { getMeta } from "./steam";
import type { Game } from "./types";

let setBg: (url: string | null) => void = () => {};
let setFrame: (url: string | null) => void = () => {};
let current: Game | null = null;
let metaTimer = 0;
let bgTimer = 0;
let fxTimer = 0;
let fxCss = NEUTRAL.css;
let fxPick: FxPick = ["none"];
let lastFocus = 0;

export function initAmbience(bgLayers: HTMLElement[], frameLayers: HTMLElement[]): void {
  setBg = fader(bgLayers);
  setFrame = fader(frameLayers);
}

export function accentFor(key: string, url: string, steam: boolean): Promise<Accent | null> {
  if (ACCENTS.has(key)) return Promise.resolve(ACCENTS.get(key) ?? null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => { const a = extractAccent(img); ACCENTS.set(key, a); resolve(a); };
    let retried = false;
    img.onerror = () => {
      if (steam && !retried) { retried = true; void retryArt(key, "library_capsule", img.src).then((u) => { if (u) img.src = u; else img.onerror?.(new Event("error")); }); return; }
      ACCENTS.set(key, null);
      resolve(null);
    };
    img.src = url;
  });
}

export function focusGame(g: Game | null, trailer: "home" | "page" | "none"): void {
  const same = g !== null && g === current;
  current = g;
  clearTimeout(metaTimer);
  const id = g?.steamAppId ?? null;
  const key = id ?? (g?.epicAppName ? `epic:${g.epicAppName}` : null);
  useStore.getState().setEgg(id === EGG_APPID);

  if (!same) {
    holdFx(450);
    const hero = g ? gameArt(g, "library_hero") : null;
    const portrait = g ? gameArt(g, "library_capsule") : null;
    clearTimeout(bgTimer);
    const settle = () => {
      if (current !== g) return;
      applyAccent((key && ACCENTS.get(key)) || NEUTRAL);
      setBg(hero);
      setFrame(hero);
      fxCss = ((key && ACCENTS.get(key)) || NEUTRAL).css;
      const guess = pickFx(g);
      clearTimeout(fxTimer);
      fxPick = guess;
      if (!id) setFx(fxPick, fxCss);
      else {
        fxTimer = window.setTimeout(() => { if (current === g) setFx(fxPick, fxCss); }, 250);
        void getMeta(id).then((m) => {
          if (current !== g) return;
          clearTimeout(fxTimer);
          fxPick = m ? pickFx(g, m) : guess;
          setFx(fxPick, fxCss);
        });
      }
      if (key && portrait && !ACCENTS.has(key)) {
        void accentFor(key, portrait, !!id).then((a) => {
          if (current !== g) return;
          applyAccent(a ?? NEUTRAL);
          fxCss = (a ?? NEUTRAL).css;
          setFx(fxPick, fxCss);
        });
      }
    };
    const now = performance.now();
    bgTimer = window.setTimeout(settle, now - lastFocus > 400 ? 0 : 130);
    lastFocus = now;
  }

  if (trailer === "none" || !id || id === EGG_APPID) { stopTrailer(); return; }
  if (trailer === "page") {
    void getMeta(id).then((m) => { if (current === g) playTrailer(m?.trailer ?? null); });
    return;
  }
  if (same) return;
  stopTrailer();
  metaTimer = window.setTimeout(() => {
    void getMeta(id).then((m) => { if (current === g) scheduleTrailer(m?.trailer ?? null, 700); });
  }, 500);
}
