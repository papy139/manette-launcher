/**
 * Images et bandes-annonces (docs/DA.md, « Cadre média » et « Son »).
 * - fader : fondu enchaîné entre deux calques d'image (fond flouté, cadre net).
 * - bandes-annonces : deux lecteurs <video> dans le cadre, pour des fondus image ET son sans coupure.
 */
import Hls from "hls.js";
import { useStore } from "./store";

export const CDN = (appid: string) => `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appid}/`;

/**
 * Fondu enchaîné entre deux calques : la nouvelle image n'apparaît qu'une fois chargée.
 * null (jeu sans image Steam) : on efface, pour ne pas laisser l'image d'un autre jeu.
 */
export function fader(layers: HTMLElement[]): (url: string | null) => void {
  let cur = 0, wanted = "";
  return (url) => {
    if (url === wanted) return;
    if (!url) { wanted = ""; layers.forEach((l) => l.classList.remove("on")); return; }
    wanted = url;
    const img = new Image();
    img.onload = () => {
      if (wanted !== url) return; // l'utilisateur est déjà passé à un autre jeu
      const next = layers[1 - cur]!;
      next.style.backgroundImage = `url("${url}")`;
      next.classList.add("on");
      layers[cur]!.classList.remove("on");
      cur = 1 - cur;
    };
    img.src = url;
  };
}

// ----------------------------------------------------------------------------------------------
// Bandes-annonces
// ----------------------------------------------------------------------------------------------
type Kind = "home" | "page" | "shot";
const VOL: Record<Kind, number> = { home: 0.35, page: 0.85, shot: 0.2 };
interface Player { v: HTMLVideoElement; hls: Hls | null; url: string | null; raf: number }

let players: Player[] = [];
let shotLayer: HTMLElement | null = null;
let active: Player | null = null;
let kind: Kind = "home";
let timer = 0;

/** À appeler une fois, avec le cadre qui contient les deux <video> et le calque des captures. */
export function initMedia(frame: HTMLElement): void {
  players = [...frame.querySelectorAll("video")].map((v) => ({ v, hls: null, url: null, raf: 0 }));
  shotLayer = frame.querySelector<HTMLElement>("#shot");
}

const target = () => {
  const { music, volume } = useStore.getState().settings;
  return music ? VOL[kind] * volume : 0;
};

/** Fait glisser le volume (fondu sonore), en restant toujours entre 0 et 1. */
function ramp(p: Player, to: number, ms: number, done?: () => void) {
  cancelAnimationFrame(p.raf);
  const from = p.v.volume, t0 = performance.now();
  const step = (t: number) => {
    const k = Math.min(1, Math.max(0, (t - t0) / ms)); // l'horloge d'animation peut précéder t0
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
  p.hls = null; p.url = null;
  p.v.pause(); p.v.removeAttribute("src"); p.v.load();
}

/** Arrête la bande-annonce : l'image s'efface en 300 ms, le son descend en 1,2 s. */
export function stopTrailer(): void {
  clearTimeout(timer);
  const old = active;
  active = null;
  if (old) { old.v.classList.remove("on"); ramp(old, 0, 1200, () => release(old)); }
}

/** Lance la bande-annonce après un délai (accueil : 1,2 s d'arrêt sur un jeu). */
export function scheduleTrailer(url: string | null, delayMs: number): void {
  if (url && active?.url === url) return;
  stopTrailer();
  if (url) timer = window.setTimeout(() => playTrailer(url), delayMs);
}

/** Lance tout de suite la bande-annonce (fiche). Même vidéo déjà en cours : on la garde. */
export function playTrailer(url: string | null): void {
  if (!url || active?.url === url || !Hls.isSupported()) return;
  stopTrailer();
  const p = players.reduce((a, b) => (a.url === null ? a : b.url === null ? b : a.v.volume <= b.v.volume ? a : b));
  release(p);
  active = p; p.url = url;
  p.v.volume = 0; p.v.muted = true; // démarrage muet, le son monte une fois l'image prête
  p.hls = new Hls({ startPosition: 6, capLevelToPlayerSize: true, maxBufferLength: 12 }); // saute les logos d'éditeur
  p.hls.loadSource(url);
  p.hls.attachMedia(p.v);
  p.v.onplaying = () => {
    if (active !== p) return;
    if (!shotLayer?.classList.contains("on")) p.v.classList.add("on");
    p.v.muted = false;
    ramp(p, target(), 800);
  };
  void p.v.play().catch(() => {});
}

/** Volume selon l'endroit : accueil 35 %, fiche 85 %, captures 20 % (× réglage Volume). */
export function setVolumeTarget(k: Kind, ms = 500): void {
  kind = k;
  if (active) ramp(active, target(), ms);
}
/** Les réglages ont changé (son coupé, volume) : on suit en 250 ms. */
export function refreshVolume(): void {
  if (active) ramp(active, target(), 250);
}

/** Affiche une capture dans le cadre à la place de la vidéo (null : retour à la vidéo). */
export function setFrameShot(url: string | null): void {
  if (!shotLayer) return;
  if (url) {
    shotLayer.style.backgroundImage = `url("${url}")`;
    shotLayer.classList.add("on");
    active?.v.classList.remove("on");
  } else {
    shotLayer.classList.remove("on");
    if (active && active.v.readyState >= 2) active.v.classList.add("on");
  }
}
