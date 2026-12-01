type Fx = string | [string, string[]];
const AUTUMN = ["#e08a3c", "#c9572b", "#e8b04a"];
const NEON = ["#ff2bd6", "#2bf0ff"];

export const FX_BY_APPID: Record<string, Fx> = {
  219150: ["glitch", NEON], 4125930: ["sparks", ["#ff4d6d"]], 289650: "embers", 383180: "rain", 3513350: ["petals", ["#cfe8ff", "#ffffff"]],
  3564740: "petals", 1367080: "stars", 1872550: ["stars", ["#9dff6b", "#ffffff"]], 1172620: "bubbles", 1510860: ["leaves", ["#8fd14f", "#b6e36a"]],
  1180660: "snow", 287630: ["dust", ["#ffcf7a"]], 319630: ["butterflies", ["#5ab4ff"]], 383870: ["embers", ["#ff8a3d"]], 532210: ["leaves", AUTUMN],
  845070: "snow", 1172470: ["embers", ["#ff5a36"]], 1203220: ["embers", ["#ff3b3b"]], 1607250: ["sparks", ["#ffe14d", "#2bf0ff"]], 1368430: ["glitch", ["#ff4fa3", "#7df9ff"]],
  518790: ["leaves", AUTUMN], 291550: ["sparks", ["#ffd23f", "#5ab4ff"]], 311730: "sparks", 4144680: "sparks", 577940: ["sparks", ["#b07cff", "#ffffff"]],
  838380: "sparks", 2072560: ["sparks", ["#ffe14d", "#ff9d2e"]], 921590: ["sparks", ["#7fd8ff", "#ffffff"]], 236390: "ash", 1599600: "confetti",
  11020: "streaks", 2225070: "streaks", 2077750: "streaks", 244210: "streaks", 2379780: "suits",
  1238840: "ash", 1240440: "stars", 1938090: ["embers", ["#ff7a2e"]], 220: "ash", 2406770: "fog",
  286690: "ash", 43160: "ash", 440: "confetti", 476600: ["embers", ["#ff8a3d"]], 730: ["dust", ["#e2c58f"]],
  500: "rain", 550: "rain", 359550: ["sparks", ["#ffffff", "#ffd23f"]], 393380: ["dust", ["#cbb68e"]], 413150: ["leaves", ["#8fd14f", "#6fbf3a"]],
  2328760: ["sparks", ["#ff2bd6", "#ffe14d", "#2bf0ff"]], 2099990: ["fireflies", ["#9dff6b"]], 2767030: ["sparks", ["#ffd23f", "#ff4d6d"]], 444090: ["fireflies", ["#7fe7ff"]], 1721470: "fog",
  2835570: ["fog", ["#ff9a9a"]], 739630: "fog", 1194630: "fog", 1281590: "ash", 1567020: ["embers", ["#ff5a36"]],
  939850: "rain", 1085660: "stars", 2074920: "stars", 230410: ["stars", ["#ffe9a8", "#ffffff"]], 49520: ["dust", ["#e8b04a"]],
  2371630: ["pixels", ["#7fd8ff"]], 1056640: "stars", 961200: ["sparks", ["#ffd23f", "#7fd8ff"]], 1174180: ["embers", ["#ff7a2e"]], 225540: ["embers", ["#ff8a3d"]],
  2668510: ["dust", ["#e2b27a"]], 2951690: "confetti", 400: ["sparks", ["#3fa9ff", "#ff9a2e"]], 620: ["sparks", ["#3fa9ff", "#ff9a2e"]], 380600: "ripples",
  1091500: ["glitch", ["#fcee0a", "#00f0ff"]], 621830: ["dust", ["#d9a066"]], 1942280: ["pixels", ["#ffb347", "#ffffff"]], 2163330: "ash", 105600: ["pixels", ["#8fd14f", "#7fd8ff", "#e8b04a"]],
  387990: ["sparks", ["#ffd23f", "#ffffff"]], 284160: ["dust", ["#e2c58f"]], 1515640: ["glitch", ["#c77dff", "#2bf0ff"]], 2300320: ["dust", ["#f0d27a"]], 1465360: "snow",
  2104890: ["dust", ["#d9b27a"]], 227300: "rain", 270880: ["dust", ["#e2b27a"]], 1222670: ["fireflies", ["#7dff8a"]], 1665460: "confetti",
  3354750: "streaks", 2290180: "streaks", 460920: "snow", 368230: ["fireflies", ["#ffd56b"]], 1326470: "snow",
  242760: ["leaves", ["#6fbf3a", "#4e8f2e"]], 264710: "bubbles", 346110: ["leaves", ["#6fbf3a", "#8fd14f"]], 648800: "bubbles", 526870: ["fireflies", ["#7fe7ff"]],
};

export function fxOf(appid: string | null): [string, string[]?] {
  const v = appid ? FX_BY_APPID[appid] : undefined;
  return !v ? ["none"] : Array.isArray(v) ? [v[0], v[1]] : [v];
}

interface P { [k: string]: any }
interface Effect {
  n: number;
  cols?: string[] | null;
  spawn?: (p: P, init: boolean) => P;
  move?: (p: P, t: number) => boolean;
  draw?: (p: P, t: number) => void;
  tick?: (t: number) => void;
}

let c2: CanvasRenderingContext2D | null = null;
let W = 0, H = 0, K = 1, fxT = 0, enabled = true, clean = false;
let parts: P[] = [], mode = "none", cols: string[] = ["#ffffff"];
const R = Math.random, TAU = Math.PI * 2;
const col = () => cols[Math.floor(R() * cols.length)]!;
const ctx = () => c2!;

const sprites = new Map<string, HTMLCanvasElement>();
function glow(color: string): HTMLCanvasElement {
  let s = sprites.get(color);
  if (!s) {
    s = document.createElement("canvas");
    s.width = s.height = 64;
    const g = s.getContext("2d")!, gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, color); gr.addColorStop(0.22, color); gr.addColorStop(0.45, color + "55"); gr.addColorStop(1, color + "00");
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    sprites.set(color, s);
  }
  return s;
}
function dot(p: P, blur = 0) {
  const c = ctx(), r = p.r * K;
  if (blur && /^#[0-9a-f]{6}$/i.test(p.c)) { const s = (r + blur * K) * 2.2; c.drawImage(glow(p.c), p.x - s / 2, p.y - s / 2, s, s); return; }
  c.fillStyle = p.c;
  c.beginPath(); c.arc(p.x, p.y, r, 0, TAU); c.fill();
}
const fall = (p: P, init: boolean, vy: number) => Object.assign(p, { x: R() * W, y: init ? R() * H : -20 * K, ph: R() * TAU, c: col(), vy: vy * K });
const rise = (p: P, init: boolean, vy: number) => Object.assign(p, { x: R() * W, y: init ? R() * H : H + 20 * K, ph: R() * TAU, c: col(), vy: -vy * K });

const EFFECTS: Record<string, Effect> = {
  none: { n: 0 },
  snow: { n: 140, cols: ["#ffffff"], spawn: (p, i) => Object.assign(fall(p, i, 0.5 + R() * 1.1), { r: 1 + R() * 2.2, a: 0.45 + R() * 0.45 }),
    move: (p, t) => { p.y += p.vy; p.x += Math.sin(t / 900 + p.ph) * 0.4 * K; return p.y < H + 20 * K; }, draw: (p) => dot(p) },
  ash: { n: 80, cols: ["#a8a8a8", "#7d7d7d"], spawn: (p, i) => Object.assign(fall(p, i, 0.25 + R() * 0.5), { r: 1 + R() * 2, a: 0.3 + R() * 0.4, rot: R() * TAU }),
    move: (p, t) => { p.y += p.vy; p.x += Math.sin(t / 1400 + p.ph) * 0.5 * K; p.rot += 0.01; return p.y < H + 20 * K; },
    draw: (p) => { const c = ctx(); c.fillStyle = p.c; c.save(); c.translate(p.x, p.y); c.rotate(p.rot); c.fillRect(-p.r * K, -p.r * 0.5 * K, p.r * 2 * K, p.r * K); c.restore(); } },
  rain: { n: 130, cols: ["#b9d3ff"], spawn: (p, i) => Object.assign(fall(p, i, 10 + R() * 6), { len: 14 + R() * 18, a: 0.12 + R() * 0.25 }),
    move: (p) => { p.y += p.vy; p.x -= p.vy * 0.18; return p.y < H + 40 * K; },
    draw: (p) => { const c = ctx(); c.strokeStyle = p.c; c.lineWidth = K; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x + p.len * 0.18 * K, p.y - p.len * K); c.stroke(); } },
  fog: { n: 9, cols: ["#ffffff"], spawn: (p, i) => Object.assign(p, { x: i ? R() * W : -0.4 * W, y: H * (0.2 + R() * 0.8), r: ((0.18 + R() * 0.2) * H) / K, vx: (0.15 + R() * 0.3) * K, c: col(), a: 0.05 + R() * 0.05 }),
    move: (p) => { p.x += p.vx; return p.x < W + p.r * K; },
    draw: (p) => { const c = ctx(), g = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * K); g.addColorStop(0, p.c); g.addColorStop(1, "transparent"); c.fillStyle = g; c.fillRect(p.x - p.r * K, p.y - p.r * K, p.r * 2 * K, p.r * 2 * K); } },
  embers: { n: 70, cols: ["#ff8a3d"], spawn: (p, i) => Object.assign(rise(p, i, 0.5 + R() * 1.2), { r: 0.8 + R() * 1.6, a: 0.5 + R() * 0.5 }),
    move: (p, t) => { p.y += p.vy; p.x += Math.sin(t / 700 + p.ph) * 0.5 * K; return p.y > -20 * K; }, draw: (p) => dot(p, 8) },
  fireflies: { n: 38, cols: ["#ffe066"], spawn: (p) => Object.assign(p, { x: R() * W, y: R() * H, r: 1.4 + R() * 1.6, ph: R() * TAU, sp: 0.6 + R() * 0.8, c: col(), a: 0 }),
    move: (p, t) => { p.x += Math.cos((t / 1700) * p.sp + p.ph) * 0.45 * K; p.y += Math.sin((t / 1300) * p.sp + p.ph * 2) * 0.35 * K; p.a = 0.15 + 0.75 * Math.max(0, Math.sin((t / 900) * p.sp + p.ph)); return true; },
    draw: (p) => dot(p, 14) },
  leaves: { n: 34, cols: ["#8fd14f"], spawn: (p, i) => Object.assign(fall(p, i, 0.4 + R() * 0.6), { r: 2.5 + R() * 2.5, a: 0.5 + R() * 0.4 }),
    move: (p, t) => { p.y += p.vy; p.x += Math.sin(t / 900 + p.ph) * 1.2 * K; return p.y < H + 20 * K; },
    draw: (p, t) => { const c = ctx(); c.fillStyle = p.c; c.save(); c.translate(p.x, p.y); c.rotate(Math.sin(t / 900 + p.ph)); c.beginPath(); c.ellipse(0, 0, p.r * 1.6 * K, p.r * 0.7 * K, 0, 0, TAU); c.fill(); c.restore(); } },
  petals: { n: 42, cols: ["#ffb3c8", "#ffd1dc"], spawn: (p, i) => Object.assign(fall(p, i, 0.5 + R() * 0.7), { r: 2 + R() * 2, a: 0.55 + R() * 0.35 }),
    move: (p, t) => { p.y += p.vy; p.x += (0.6 + Math.sin(t / 800 + p.ph)) * 0.8 * K; return p.y < H + 20 * K && p.x < W + 20 * K; },
    draw: (p, t) => { const c = ctx(); c.fillStyle = p.c; c.save(); c.translate(p.x, p.y); c.rotate(t / 600 + p.ph); c.scale(1, Math.abs(Math.sin(t / 400 + p.ph)) * 0.8 + 0.2); c.beginPath(); c.ellipse(0, 0, p.r * 1.4 * K, p.r * K, 0, 0, TAU); c.fill(); c.restore(); } },
  butterflies: { n: 12, cols: ["#5ab4ff"], spawn: (p, i) => Object.assign(rise(p, i, 0.3 + R() * 0.4), { r: 4 + R() * 3, a: 0.75 }),
    move: (p, t) => { p.y += p.vy; p.x += Math.sin(t / 1100 + p.ph) * 1.1 * K; return p.y > -30 * K; },
    draw: (p, t) => { const c = ctx(), f = Math.abs(Math.sin(t / 110 + p.ph)) * 0.9 + 0.1; c.fillStyle = p.c;
      for (const s of [-1, 1]) { c.beginPath(); c.ellipse(p.x + s * p.r * f * K, p.y, p.r * f * K, p.r * 1.3 * K, s * 0.4, 0, TAU); c.fill(); } } },
  bubbles: { n: 36, cols: ["#ffffff"], spawn: (p, i) => Object.assign(rise(p, i, 0.3 + R() * 0.7), { r: 2 + R() * 5, a: 0.25 + R() * 0.3 }),
    move: (p, t) => { p.y += p.vy; p.x += Math.sin(t / 700 + p.ph) * 0.5 * K; return p.y > -20 * K; },
    draw: (p) => { const c = ctx(); c.strokeStyle = p.c; c.lineWidth = K; c.beginPath(); c.arc(p.x, p.y, p.r * K, 0, TAU); c.stroke(); } },
  ripples: { n: 7, cols: ["#bfe3ff"], spawn: (p, i) => Object.assign(p, { x: R() * W, y: H * (0.45 + R() * 0.5), age: i ? R() * 3000 : 0, life: 2600 + R() * 1400, max: 40 + R() * 70, c: col(), a: 0 }),
    move: (p) => { p.age += 16; p.a = 0.45 * (1 - p.age / p.life); return p.age < p.life; },
    draw: (p) => { const c = ctx(), r = p.max * (p.age / p.life) * K; c.strokeStyle = p.c; c.lineWidth = 1.5 * K; for (const m of [1, 0.6]) { c.beginPath(); c.ellipse(p.x, p.y, r * m, r * m * 0.3, 0, 0, TAU); c.stroke(); } } },
  streaks: { n: 40, cols: null, spawn: (p, i) => Object.assign(p, { x: i ? R() * W : W + R() * W * 0.3, y: R() * H, len: 80 + R() * 160, vx: (12 + R() * 16) * K, c: col(), a: 0.12 + R() * 0.3 }),
    move: (p) => { p.x -= p.vx; return p.x > -p.len * K; },
    draw: (p) => { const c = ctx(), g = c.createLinearGradient(p.x, 0, p.x + p.len * K, 0); g.addColorStop(0, p.c); g.addColorStop(1, "transparent"); c.strokeStyle = g; c.lineWidth = 1.5 * K; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x + p.len * K, p.y); c.stroke(); } },
  sparks: { n: 64, cols: null,
    spawn: (p) => Object.assign(p, { life: 0, a: 0 }),
    tick: (t) => {
      if (t < fxT) return;
      fxT = t + 500 + R() * 900;
      const cx = W * (0.15 + R() * 0.7), cy = H * (0.15 + R() * 0.7), c = col();
      parts.filter((p) => p.life <= 0).slice(0, 16).forEach((p) => { const a = R() * TAU, s = (2 + R() * 5) * K; Object.assign(p, { x: cx, y: cy, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1, c, a: 1 }); });
    },
    move: (p) => { if (p.life <= 0) return true; p.x += p.vx; p.y += p.vy; p.vx *= 0.93; p.vy = p.vy * 0.93 + 0.08 * K; p.life -= 0.025; p.a = Math.max(0, p.life); return true; },
    draw: (p) => { if (p.life <= 0) return; const c = ctx(); c.strokeStyle = p.c; c.lineWidth = 1.8 * K; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x - p.vx * 3, p.y - p.vy * 3); c.stroke(); } },
  confetti: { n: 70, cols: ["#ff4d6d", "#ffd23f", "#3bceac", "#5e8bff", "#c77dff"], spawn: (p, i) => Object.assign(fall(p, i, 0.8 + R() * 1.2), { r: 3 + R() * 3, a: 0.85, rot: R() * TAU }),
    move: (p, t) => { p.y += p.vy; p.x += Math.sin(t / 600 + p.ph) * 0.8 * K; p.rot += 0.05; return p.y < H + 20 * K; },
    draw: (p) => { const c = ctx(); c.fillStyle = p.c; c.save(); c.translate(p.x, p.y); c.rotate(p.rot); c.scale(1, Math.cos(p.rot * 2)); c.fillRect(-p.r * K, -p.r * 0.5 * K, p.r * 2 * K, p.r * K); c.restore(); } },
  suits: { n: 22, cols: ["#ff3b3b", "#f2efe8"], spawn: (p, i) => Object.assign(fall(p, i, 0.35 + R() * 0.5), { r: 14 + R() * 16, a: 0.25 + R() * 0.35, ch: "♠♥♦♣"[Math.floor(R() * 4)], rot: R() * TAU }),
    move: (p, t) => { p.y += p.vy; p.rot += 0.006; p.x += Math.sin(t / 1500 + p.ph) * 0.3 * K; return p.y < H + 40 * K; },
    draw: (p) => { const c = ctx(); c.fillStyle = "♥♦".includes(p.ch) ? "#ff3b3b" : p.c; c.save(); c.translate(p.x, p.y); c.rotate(Math.sin(p.rot) * 0.6); c.font = `${p.r * K}px serif`; c.fillText(p.ch, -p.r * 0.35 * K, p.r * 0.35 * K); c.restore(); } },
  pixels: { n: 50, cols: null, spawn: (p, i) => Object.assign(rise(p, i, 0.3 + R() * 0.6), { r: 2 + Math.floor(R() * 4), a: 0.6 }),
    move: (p, t) => { p.y += p.vy; p.a = Math.sin(t / 250 + p.ph) > -0.3 ? 0.65 : 0.1; return p.y > -20 * K; },
    draw: (p) => { const c = ctx(), s = p.r * 2 * K; c.fillStyle = p.c; c.fillRect(Math.round(p.x / s) * s, Math.round(p.y / s) * s, s, s); } },
  glitch: { n: 7, cols: null,
    spawn: (p) => Object.assign(p, { on: 0, next: R() * 2500, y: R() * H, h: (2 + R() * 10) * K, x: R() * W * 0.6, w: W * (0.1 + R() * 0.5), c: col(), a: 0 }),
    move: (p, t) => { if (t > p.next) Object.assign(p, { on: t + 60 + R() * 120, next: t + 600 + R() * 2600, y: R() * H, x: R() * W * 0.6, w: W * (0.1 + R() * 0.5), c: col() }); p.a = t < p.on ? 0.22 : 0; return true; },
    draw: (p) => { if (!p.a) return; const c = ctx(); c.fillStyle = p.c; c.fillRect(p.x, p.y, p.w, p.h); c.fillRect(p.x + 8 * K, p.y + p.h + 3 * K, p.w * 0.4, 2 * K); } },
  stars: { n: 130, cols: ["#ffffff"], spawn: (p) => Object.assign(p, { x: R() * W, y: R() * H, r: 0.5 + R() * 1.2, ph: R() * TAU, sp: 0.5 + R() * 1.5, c: col(), a: 0 }),
    move: (p, t) => { p.a = 0.2 + 0.6 * (0.5 + 0.5 * Math.sin((t / 700) * p.sp + p.ph)); p.y += 0.03 * K; return p.y < H; }, draw: (p) => dot(p, p.r > 1.3 ? 6 : 0) },
  dust: { n: 60, cols: ["#e2c58f"], spawn: (p, i) => Object.assign(p, { x: i ? R() * W : -20 * K, y: R() * H, r: 0.8 + R() * 2.2, vx: (0.2 + R() * 0.7) * K, ph: R() * TAU, c: col(), a: 0.15 + R() * 0.35 }),
    move: (p, t) => { p.x += p.vx; p.y += Math.sin(t / 1200 + p.ph) * 0.3 * K; return p.x < W + 20 * K; }, draw: (p) => dot(p) },
};

function resize(canvas: HTMLCanvasElement) {
  K = Math.min(devicePixelRatio, 1);
  const w = Math.round(canvas.clientWidth * K), h = Math.round(canvas.clientHeight * K);
  if (!w || !h || (w === W && h === H)) return;
  const sx = W ? w / W : 1, sy = H ? h / H : 1;
  W = canvas.width = w;
  H = canvas.height = h;
  for (const p of parts) { p.x *= sx; p.y *= sy; }
  clean = false;
}

export function startFx(canvas: HTMLCanvasElement): () => void {
  c2 = canvas.getContext("2d");
  resize(canvas);
  const ro = new ResizeObserver(() => resize(canvas));
  ro.observe(canvas);
  let raf = 0;
  const frame = (t: number) => {
    raf = requestAnimationFrame(frame);
    const c = ctx();
    const E = EFFECTS[mode];
    const idle = !enabled || !E || mode === "none";
    if (idle && clean) return;
    c.clearRect(0, 0, W, H);
    clean = idle;
    if (idle) return;
    E.tick?.(t);
    const b = document.body.classList;
    const [fx, fy] = b.contains("s-home") ? [0.36 * W, 0.23 * H] : b.contains("s-page") ? [0.14 * W, 0.14 * H] : [0, H];
    for (const p of parts) {
      if (!E.move!(p, t)) { E.spawn!(p, false); continue; }
      const edge = Math.min(1, fx ? p.x / fx : 1, (H - p.y) / fy);
      if (edge <= 0) continue;
      c.globalAlpha = p.a * edge;
      E.draw!(p, t);
    }
    c.globalAlpha = 1;
  };
  raf = requestAnimationFrame(frame);
  return () => { cancelAnimationFrame(raf); ro.disconnect(); };
}

export function setFx(appid: string | null, accentCss: string, canvas: HTMLCanvasElement | null): void {
  const [next, own] = fxOf(appid);
  const nextCols = own ?? EFFECTS[next]?.cols ?? [accentCss];
  if (next === mode && String(nextCols) === String(cols)) return;
  canvas?.classList.add("off");
  setTimeout(() => {
    mode = next; cols = nextCols; fxT = 0;
    const E = EFFECTS[mode]!;
    parts = Array.from({ length: E.n }, () => E.spawn!({}, true));
    canvas?.classList.toggle("off", !enabled);
  }, 200);
}

export function setFxEnabled(on: boolean, canvas: HTMLCanvasElement | null): void {
  enabled = on;
  canvas?.classList.toggle("off", !on);
}
