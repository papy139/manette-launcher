import Hls from "hls.js";
import { onAction } from "./input";
import { useStore } from "./store";
import { gfxLevel } from "./gfx";

const cssUrl = (u: string): string => `url("${u.replace(/["\\\n]/g, encodeURIComponent)}")`;

export const CDN = (appid: string) => `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appid}/`;

export function fader(layers: HTMLElement[]): (url: string | null, cut?: boolean) => void {
  let cur = 0,
    wanted = "",
    shown = "";
  return (url, cut = false) => {
    if (cut) {
      if (url !== shown) shown = "";
      layers.forEach((l, i) => {
        if (!shown || i !== cur) {
          l.classList.add("cut");
          l.classList.remove("on");
        }
      });
    }
    if (url === wanted) return;
    if (!url) {
      wanted = shown = "";
      layers.forEach((l) => l.classList.remove("on"));
      return;
    }
    wanted = url;
    const img = new Image();
    img.onload = () => {
      if (wanted !== url || shown === url) return;
      const next = layers[1 - cur]!;
      next.style.backgroundImage = cssUrl(url);
      next.classList.remove("cut");
      next.classList.add("on");
      layers[cur]!.classList.remove("on");
      cur = 1 - cur;
      shown = url;
    };
    img.onerror = () => {
      if (wanted === url) {
        wanted = shown = "";
        layers.forEach((l) => l.classList.remove("on"));
      }
    };
    img.src = url;
    if (img.complete && img.naturalWidth) img.onload(new Event("load"));
  };
}

type Kind = "home" | "page" | "shot";
const VOL: Record<Kind, number> = { home: 0.35, page: 0.85, shot: 0.2 };
interface Player {
  v: HTMLVideoElement;
  hls: Hls | null;
  url: string | null;
  raf: number;
}

let players: Player[] = [];
let shotLayers: HTMLElement[] = [];
let top = 0;
let shotOn = false;
let looping = true;
let fading = false;
const endFns = new Set<() => void>();
export const onTrailerEnd = (fn: () => void): (() => void) => {
  endFns.add(fn);
  return () => endFns.delete(fn);
};
let active: Player | null = null;
let kind: Kind = "home";
let timer = 0;
let awake = false;

export function initMedia(frame: HTMLElement): void {
  players = [...frame.querySelectorAll("video")].map((v) => ({ v, hls: null, url: null, raf: 0 }));
  shotLayers = [...frame.querySelectorAll<HTMLElement>(".shot2")];
  const wake = () => {
    if (awake) return;
    awake = true;
    off();
    removeEventListener("pointerdown", wake, true);
    if (active) ramp(active, target(), 2500);
  };
  const off = onAction(wake);
  addEventListener("pointerdown", wake, true);
}

const target = () => {
  const { music, volume, volTrailer } = useStore.getState().settings;
  return music && awake && !fading && useStore.getState().settings.onboarded ? VOL[kind] * volume * volTrailer : 0;
};

function ramp(p: Player, to: number, ms: number, done?: () => void) {
  cancelAnimationFrame(p.raf);
  const from = p.v.volume,
    t0 = performance.now();
  const step = (t: number) => {
    const k = Math.min(1, Math.max(0, (t - t0) / ms));
    p.v.volume = Math.min(1, Math.max(0, from + (to - from) * k));
    if (k < 1) p.raf = requestAnimationFrame(step);
    else done?.();
  };
  p.raf = requestAnimationFrame(step);
}
function release(p: Player) {
  if (p === active) return;
  cancelAnimationFrame(p.raf);
  p.hls?.destroy();
  p.hls = null;
  p.url = null;
  p.v.pause();
  p.v.removeAttribute("src");
  p.v.load();
}

export function sleepMedia(on: boolean): void {
  if (on) active?.v.pause();
  else void active?.v.play().catch(() => {});
}

export function stopTrailer(): void {
  clearTimeout(timer);
  const old = active;
  active = null;
  if (old) {
    old.v.classList.remove("on");
    ramp(old, 0, 1200, () => release(old));
  }
}

export function scheduleTrailer(url: string | null, delayMs: number): void {
  if (url && active?.url === url) return;
  stopTrailer();
  if (url) timer = window.setTimeout(() => playTrailer(url), delayMs);
}

export function playTrailer(url: string | null): void {
  if (url && active?.url === url) return;
  stopTrailer();
  if (!url || !Hls.isSupported()) return;
  const p = players.reduce((a, b) => (a.url === null ? a : b.url === null ? b : a.v.volume <= b.v.volume ? a : b));
  release(p);
  active = p;
  p.url = url;
  fading = false;
  p.v.classList.remove("slow");
  p.v.volume = 0;
  p.v.muted = true;
  const q = gfxLevel();
  const hls = (p.hls = new Hls({ startPosition: 6, capLevelToPlayerSize: q === "mid", maxBufferLength: 12 }));
  hls.on(Hls.Events.MANIFEST_PARSED, (_, d) => {
    if (q === "ultra") hls.currentLevel = d.levels.length - 1;
    else hls.autoLevelCapping = Math.max(0, d.levels.filter((l) => l.height <= (q === "eco" ? 480 : 720)).length - 1);
  });
  hls.on(Hls.Events.ERROR, (_, d) => {
    if (d.fatal && active === p) stopTrailer();
  });
  hls.loadSource(url);
  p.hls.attachMedia(p.v);
  p.v.onplaying = () => {
    if (active !== p) return;
    if (useStore.getState().asleep) return p.v.pause();
    p.v.classList.remove("cut");
    if (!shotOn) p.v.classList.add("on");
    p.v.muted = false;
    ramp(p, target(), 800);
  };
  p.v.loop = looping;
  p.v.onended = () => {
    if (active === p) endFns.forEach((f) => f());
  };
  p.v.ontimeupdate = () => {
    const left = p.v.duration - p.v.currentTime;
    if (active !== p || looping || fading || !(left < 2.5)) return;
    fading = true;
    ramp(p, 0, left * 1000);
  };
  void p.v.play().catch(() => {});
}

export function cutFrame(): void {
  players.forEach((p) => {
    if (p !== active) {
      p.v.classList.add("cut");
      p.v.classList.remove("on");
    }
  });
}

export function setTrailerLoop(on: boolean): void {
  looping = on;
  players.forEach((p) => {
    p.v.loop = on;
  });
}

export function replayTrailer(): void {
  if (!active) return;
  fading = false;
  active.v.currentTime = 0;
  void active.v.play().catch(() => {});
  ramp(active, target(), 800);
}

export function setVolumeTarget(k: Kind, ms = 500): void {
  kind = k;
  if (active) ramp(active, target(), ms);
}
export function refreshVolume(): void {
  if (active) ramp(active, target(), 250);
}

export function setFrameShot(url: string | null, slow = false): void {
  const a = shotLayers[top],
    b = shotLayers[1 - top];
  if (!a || !b) return;
  shotOn = !!url;
  [a, b, active?.v].forEach((e) => e?.classList.toggle("slow", slow));
  if (!url) {
    a.classList.remove("on");
    b.classList.remove("on");
    if (active?.v.ended) replayTrailer();
    else if (active && active.v.readyState >= 2) active.v.classList.add("on");
    return;
  }
  active?.v.classList.remove("on");
  const css = cssUrl(url);
  if (slow && a.classList.contains("on") && a.style.backgroundImage !== css) {
    b.style.backgroundImage = css;
    b.classList.add("on");
    a.classList.remove("on");
    top = 1 - top;
  } else {
    a.style.backgroundImage = css;
    a.classList.add("on");
    b.classList.remove("on");
  }
}

export const trailerAudible = (): boolean => players.some((p) => p.url !== null && !p.v.paused && !p.v.muted && p.v.volume > 0.03);
