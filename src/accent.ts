export interface Accent {
  css: string;
  on: "#0a0a0a" | "#ffffff";
}
export const NEUTRAL: Accent = { css: "#e8e2d6", on: "#0a0a0a" };

function hslOf(r: number, g: number, b: number): [number, number, number] {
  const mx = Math.max(r, g, b),
    mn = Math.min(r, g, b),
    l = (mx + mn) / 2;
  const s = mx === mn ? 0 : (mx - mn) / (1 - Math.abs(2 * l - 1));
  const h = mx === mn ? 0 : mx === r ? ((g - b) / (mx - mn)) % 6 : mx === g ? (b - r) / (mx - mn) + 2 : (r - g) / (mx - mn) + 4;
  return [(h * 60 + 360) % 360, s, l];
}
function rgbOf(h: number, s: number, l: number): [number, number, number] {
  const k = (n: number) => (n + h / 30) % 12,
    a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)];
}
export function hslLum(h: number, s: number, l: number): number {
  const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = rgbOf(h, s, l);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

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

export function extractAccent(img: HTMLImageElement): Accent | null {
  const c = document.createElement("canvas");
  c.width = 30;
  c.height = 45;
  const x = c.getContext("2d", { willReadFrequently: true });
  if (!x) return null;
  x.drawImage(img, 0, 0, 30, 45);
  const d = x.getImageData(0, 0, 30, 45).data;
  const B = Array.from({ length: 18 }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i]! / 255,
      g = d[i + 1]! / 255,
      b = d[i + 2]! / 255,
      [h, s, l] = hslOf(r, g, b);
    if (s < 0.25 || l < 0.1 || l > 0.92) continue;
    const wt = s * s * (1 - Math.abs(l - 0.55)),
      k = B[Math.floor(h / 20) % 18]!;
    k.w += wt;
    k.r += r * wt;
    k.g += g * wt;
    k.b += b * wt;
  }
  const best = B.reduce((a, b) => (b.w > a.w ? b : a));
  if (!best.w) return null;
  return clampAccent(...hslOf(best.r / best.w, best.g / best.w, best.b / best.w));
}

export function logoFit(img: HTMLImageElement): { ratio: number; crop: string } | null {
  const W = 160,
    H = Math.max(1, Math.round((W * img.naturalHeight) / Math.max(1, img.naturalWidth)));
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const x = c.getContext("2d", { willReadFrequently: true });
  if (!x) return null;
  x.drawImage(img, 0, 0, W, H);
  const d = x.getImageData(0, 0, W, H).data;
  let top = H,
    bottom = -1,
    left = W,
    right = -1;
  for (let y = 0; y < H; y++)
    for (let i = 0; i < W; i++) {
      if (d[(y * W + i) * 4 + 3]! < 24) continue;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
      if (i < left) left = i;
      if (i > right) right = i;
    }
  if (bottom < 0) return null;
  const pct = (v: number, n: number) => `${((v / n) * 100).toFixed(2)}%`;
  return {
    ratio: (right - left + 1) / (bottom - top + 1),
    crop: `inset(${pct(top, H)} ${pct(W - 1 - right, W)} ${pct(H - 1 - bottom, H)} ${pct(left, W)})`,
  };
}

export function isDark(img: HTMLImageElement): boolean {
  const c = document.createElement("canvas");
  c.width = 48;
  c.height = 24;
  const x = c.getContext("2d", { willReadFrequently: true });
  if (!x) return false;
  x.drawImage(img, 0, 0, 48, 24);
  const d = x.getImageData(0, 0, 48, 24).data;
  let bright = 0,
    n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3]! <= 128) continue;
    n++;
    if ((0.2126 * d[i]! + 0.7152 * d[i + 1]! + 0.0722 * d[i + 2]!) / 255 > 0.55) bright++;
  }
  return n > 0 && bright / n < 0.08;
}

export const THEMES: { v: string; label: string; a: Accent | null }[] = [
  { v: "auto", label: "Selon le jeu", a: null },
  { v: "rgb", label: "RGB", a: { css: "#ece8df", on: "#0a0a0a" } },
  { v: "rose", label: "Rose néon", a: { css: "#ff4fa3", on: "#0a0a0a" } },
  { v: "cyan", label: "Cyan", a: { css: "#3de8ff", on: "#0a0a0a" } },
  { v: "vert", label: "Vert", a: { css: "#4ade80", on: "#0a0a0a" } },
  { v: "orange", label: "Orange", a: { css: "#ff9a3d", on: "#0a0a0a" } },
  { v: "violet", label: "Violet", a: { css: "#a78bfa", on: "#0a0a0a" } },
  { v: "rouge", label: "Rouge", a: { css: "#ff4d5e", on: "#0a0a0a" } },
  { v: "blanc", label: "Blanc", a: { css: "#ece8df", on: "#0a0a0a" } },
];
let fixed: Accent | null = null,
  last: Accent = NEUTRAL;

export function setTheme(v: string): void {
  fixed = THEMES.find((t) => t.v === v)?.a ?? null;
  applyAccent(last);
}

export function applyAccent(a: Accent): void {
  last = a;
  const c = fixed ?? a;
  document.documentElement.style.setProperty("--accent", c.css);
  document.documentElement.style.setProperty("--on-accent", c.on);
}

export const ACCENTS = new Map<string, Accent | null>();
