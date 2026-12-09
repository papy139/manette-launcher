import { ACCENTS, NEUTRAL, applyAccent, extractAccent, type Accent } from "./accent";
import { pickFx, setFx, type FxPick } from "./fx";
import { gameArt, retryArt } from "./art";
import { cutFrame, fader, playTrailer, scheduleTrailer, stopTrailer } from "./media";
import { getMeta, peekMeta, type SteamMeta } from "./steam";
import type { Game } from "./types";

let setBg: (url: string | null, cut?: boolean) => void = () => {};
let setFrame: (url: string | null, cut?: boolean) => void = () => {};
let current: Game | null = null;
let metaTimer = 0;
let bgTimer = 0;
let pending: (() => void) | null = null;
let fxTimer = 0;
let fetchTimer = 0;
let fxCss = NEUTRAL.css;
let fxPick: FxPick = ["none"];
let lastFocus = 0;
let mode = "none";
const warm = new Image();

export function initAmbience(bgLayers: HTMLElement[], frameLayers: HTMLElement[]): void {
  setBg = fader(bgLayers);
  setFrame = fader(frameLayers);
}

function accentFor(key: string, url: string, steam: boolean): Promise<Accent | null> {
  if (ACCENTS.has(key)) return Promise.resolve(ACCENTS.get(key) ?? null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      let a: Accent | null = null;
      try {
        a = extractAccent(img);
      } catch {
        a = null;
      }
      ACCENTS.set(key, a);
      resolve(a);
    };
    let retried = false;
    img.onerror = () => {
      if (steam && !retried) {
        retried = true;
        void retryArt(key, "library_capsule", img.src).then((u) => {
          if (u) img.src = u;
          else img.onerror?.(new Event("error"));
        });
        return;
      }
      ACCENTS.set(key, null);
      resolve(null);
    };
    img.src = url;
  });
}

export function focusGame(g: Game | null, trailer: "home" | "page" | "none"): void {
  const same = g !== null && current !== null && g.id === current.id && gameArt(g, "library_hero") === gameArt(current, "library_hero");
  current = g;
  mode = trailer;
  const live = () => current?.id === g?.id;
  if (!same || trailer !== "home") clearTimeout(metaTimer);
  const id = g?.steamAppId ?? null;
  const key = id ?? (g?.epicAppName ? `epic:${g.epicAppName}` : null);

  if (!same) {
    const hero = g ? gameArt(g, "library_hero") : null;
    const portrait = g ? gameArt(g, "library_capsule") : null;
    if (hero) warm.src = hero;
    clearTimeout(bgTimer);
    clearTimeout(fetchTimer);
    clearTimeout(fxTimer);
    fxCss = ((key && ACCENTS.get(key)) || NEUTRAL).css;
    fxPick = pickFx(g);
    if (!id) setFx(fxPick, fxCss);
    else {
      fxTimer = window.setTimeout(() => {
        if (live()) setFx(fxPick, fxCss);
      }, 120);
      const apply = (m: SteamMeta | null) => {
        if (!live() || !m) return;
        clearTimeout(fxTimer);
        fxPick = pickFx(g, m);
        setFx(fxPick, fxCss);
      };
      void peekMeta(id).then((m) => {
        if (m) apply(m);
        else if (live()) fetchTimer = window.setTimeout(() => void getMeta(id).then(apply), 700);
      });
    }
    const settle = () => {
      if (!live()) return;
      applyAccent((key && ACCENTS.get(key)) || NEUTRAL);
      setBg(hero);
      setFrame(hero);
      if (key && portrait && !ACCENTS.has(key)) {
        void accentFor(key, portrait, !!id).then((a) => {
          if (!live()) return;
          applyAccent(a ?? NEUTRAL);
          fxCss = (a ?? NEUTRAL).css;
          setFx(fxPick, fxCss);
        });
      }
    };
    const now = performance.now();
    pending = settle;
    bgTimer = window.setTimeout(
      () => {
        pending = null;
        settle();
      },
      trailer === "page" || now - lastFocus > 400 ? 0 : 350,
    );
    lastFocus = now;
  }
  if (trailer === "page") {
    const hero = g ? gameArt(g, "library_hero") : null;
    cutFrame();
    setBg(hero, true);
    setFrame(hero, true);
    if (pending) {
      clearTimeout(bgTimer);
      const f = pending;
      pending = null;
      f();
    }
  }

  if (trailer === "none" || !id || g?.customArt) {
    stopTrailer();
    return;
  }
  if (trailer === "page") {
    if (!same) stopTrailer();
    void getMeta(id).then((m) => {
      if (live() && mode === "page") playTrailer(m?.trailer ?? null);
    });
    return;
  }
  if (same) return;
  stopTrailer();
  metaTimer = window.setTimeout(() => {
    void getMeta(id).then((m) => {
      if (live() && mode === "home") scheduleTrailer(m?.trailer ?? null, 700);
    });
  }, 500);
}
