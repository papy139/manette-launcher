/**
 * Couleur d'accent tirée de la jaquette du jeu (docs/DA.md, « Couleurs »).
 * La partie calcul est pure et testée (accent.test.ts) ; l'extraction lit les pixels d'une image.
 */

export interface Accent { css: string; on: "#0a0a0a" | "#ffffff" }
export const NEUTRAL: Accent = { css: "#e8e2d6", on: "#0a0a0a" };

function hslOf(r: number, g: number, b: number): [number, number, number] {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  const s = mx === mn ? 0 : (mx - mn) / (1 - Math.abs(2 * l - 1));
  const h = mx === mn ? 0 : mx === r ? ((g - b) / (mx - mn)) % 6 : mx === g ? (b - r) / (mx - mn) + 2 : (r - g) / (mx - mn) + 4;
  return [(h * 60 + 360) % 360, s, l];
}
function rgbOf(h: number, s: number, l: number): [number, number, number] {
  const k = (n: number) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)];
}
/** Luminance relative (WCAG) d'une couleur HSL, entre 0 et 1. */
export function hslLum(h: number, s: number, l: number): number {
  const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = rgbOf(h, s, l);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/**
 * Rend une teinte utilisable : saturation ≥ 72 %, luminosité 50-62 %, puis éclaircie jusqu'à une
 * luminance ≥ 0,2 (contraste ≥ 4,5:1 sur le fond). Texte posé dessus : noir ou blanc, le plus lisible.
 */
export function clampAccent(h: number, s: number, l: number): Accent {
  s = Math.max(s, 0.72);
  l = Math.min(Math.max(l, 0.5), 0.62);
  while (hslLum(h, s, l) < 0.2 && l < 0.8) l += 0.02;
  const L = hslLum(h, s, l);
  return {
    css: `hsl(${Math.round(h)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%)`,
    on: (L + 0.05) / 0.05 >= 1.05 / (L + 0.05) ? "#0a0a0a" : "#ffffff",
  };
}

/** Teinte la plus « vivante » de la jaquette (18 tranches de teinte, pondérées par la saturation). */
export function extractAccent(img: HTMLImageElement): Accent | null {
  const c = document.createElement("canvas");
  c.width = 30; c.height = 45;
  const x = c.getContext("2d", { willReadFrequently: true });
  if (!x) return null;
  x.drawImage(img, 0, 0, 30, 45);
  const d = x.getImageData(0, 0, 30, 45).data;
  const B = Array.from({ length: 18 }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i]! / 255, g = d[i + 1]! / 255, b = d[i + 2]! / 255, [h, s, l] = hslOf(r, g, b);
    if (s < 0.25 || l < 0.1 || l > 0.92) continue;
    const wt = s * s * (1 - Math.abs(l - 0.55)), k = B[Math.floor(h / 20) % 18]!;
    k.w += wt; k.r += r * wt; k.g += g * wt; k.b += b * wt;
  }
  const best = B.reduce((a, b) => (b.w > a.w ? b : a));
  if (!best.w) return null;
  return clampAccent(...hslOf(best.r / best.w, best.g / best.w, best.b / best.w));
}

/** Logo illisible sur fond sombre ? Seulement s'il n'a presque aucun pixel clair (il passera en blanc). */
export function isDark(img: HTMLImageElement): boolean {
  const c = document.createElement("canvas");
  c.width = 48; c.height = 24;
  const x = c.getContext("2d", { willReadFrequently: true });
  if (!x) return false;
  x.drawImage(img, 0, 0, 48, 24);
  const d = x.getImageData(0, 0, 48, 24).data;
  let bright = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3]! <= 128) continue;
    n++;
    if ((0.2126 * d[i]! + 0.7152 * d[i + 1]! + 0.0722 * d[i + 2]!) / 255 > 0.55) bright++;
  }
  return n > 0 && bright / n < 0.08;
}

export function applyAccent(a: Accent): void {
  document.documentElement.style.setProperty("--accent", a.css);
  document.documentElement.style.setProperty("--on-accent", a.on);
}

/** Accents déjà calculés, par appid Steam (une jaquette n'est analysée qu'une fois). */
export const ACCENTS = new Map<string, Accent | null>();
