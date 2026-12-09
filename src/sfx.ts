import { currentDevice, lastAction } from "./input";
import { useStore, type SfxPack } from "./store";

let ctx: AudioContext | null = null;
export const audioCtx = (): AudioContext | null => ctx;

export function unlockAudio(): void {
  ctx ??= new AudioContext();
  if (ctx.state === "suspended") void ctx.resume();
}

interface Blip {
  f: number;
  f2?: number;
  dur: number;
  vol: number;
  type?: OscillatorType;
  delay?: number;
}
interface Pack {
  label: string;
  type?: OscillatorType;
  f: number;
  sweep?: number;
  dur: number;
  vol: number;
}
export const SFX_PACKS: Record<SfxPack, Pack> = {
  neon: { label: "Par défaut", f: 1, dur: 1, vol: 1 },
  doux: { label: "Doux", type: "sine", f: 0.55, dur: 1.4, vol: 0.9 },
  retro: { label: "Rétro 8 bits", type: "square", f: 0.7, dur: 1.2, vol: 0.45 },
  cristal: { label: "Cristal", type: "sine", f: 1.8, dur: 0.8, vol: 0.8 },
  bulle: { label: "Bulles", type: "sine", f: 0.8, sweep: 1.7, dur: 1.3, vol: 1 },
};
function blip(b: Blip): void {
  const { ui, volume, volUi, sfxPack } = useStore.getState().settings;
  if (!ui || !ctx) return;
  const p = SFX_PACKS[sfxPack] ?? SFX_PACKS.neon;
  const f = b.f * p.f,
    f2 = p.sweep ? f * p.sweep : (b.f2 ?? b.f) * p.f;
  const dur = b.dur * p.dur,
    vol = b.vol * p.vol,
    type = p.type ?? b.type ?? "triangle",
    delay = (b.delay ?? 0) * p.dur;
  const t = ctx.currentTime + delay,
    o = ctx.createOscillator(),
    g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  o.frequency.exponentialRampToValueAtTime(f2, t + dur);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol * volume * volUi, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

let rumbleEnd = 0;
let rumbleTimer = 0;
const stopRumble = (): void => {
  for (const p of navigator.getGamepads()) void p?.vibrationActuator?.reset().catch(() => {});
};

export function rumble(ms: number, weak: number, strong: number, delay = 0): void {
  const { vibration, vibPower } = useStore.getState().settings;
  if (!vibration || currentDevice() !== "pad") return;
  const k = (m: number) => Math.min(1, m * vibPower * 2);
  for (const p of navigator.getGamepads()) {
    void p?.vibrationActuator
      ?.playEffect("dual-rumble", { startDelay: delay, duration: ms, weakMagnitude: k(weak), strongMagnitude: k(strong) })
      .catch(() => {});
  }
  const end = performance.now() + delay + ms + 120;
  if (end <= rumbleEnd) return;
  rumbleEnd = end;
  clearTimeout(rumbleTimer);
  rumbleTimer = window.setTimeout(stopRumble, end - performance.now());
}

addEventListener("blur", stopRumble);
document.addEventListener("visibilitychange", stopRumble);

const sided = (ms: number, m: number): void => {
  const a = lastAction();
  if (a === "left") rumble(ms, 0, m * 0.8);
  else if (a === "right") rumble(ms, m, 0);
  else rumble(ms, m * 0.6, m * 0.5);
};

export const SFX: Record<"move" | "rail" | "edge" | "ok" | "back" | "toggle" | "tick" | "win" | "golden" | "love" | "unlove" | "launch", () => void> = {
  move: () => {
    blip({ f: 1500, f2: 1250, dur: 0.03, vol: 0.03 });
    sided(14, 0.12);
  },
  rail: () => {
    blip({ f: 950, f2: 760, dur: 0.045, vol: 0.035 });
    sided(22, 0.2);
  },
  edge: () => {
    blip({ f: 190, f2: 150, dur: 0.06, vol: 0.05, type: "sine" });
    sided(50, 0.35);
  },
  ok: () => {
    blip({ f: 660, dur: 0.05, vol: 0.05, type: "sine" });
    blip({ f: 990, dur: 0.09, vol: 0.05, type: "sine", delay: 0.055 });
    rumble(40, 0.3, 0.1);
  },
  back: () => {
    blip({ f: 740, dur: 0.045, vol: 0.045, type: "sine" });
    blip({ f: 494, dur: 0.08, vol: 0.045, type: "sine", delay: 0.05 });
    rumble(30, 0.2, 0);
  },
  toggle: () => {
    blip({ f: 1180, f2: 1480, dur: 0.05, vol: 0.04 });
    rumble(25, 0.25, 0);
  },
  tick: () => {
    blip({ f: 2100, f2: 1900, dur: 0.018, vol: 0.025, type: "square" });
    rumble(18, 0.4, 0);
  },
  love: () => {
    [784, 988, 1319, 1568].forEach((f, i) => blip({ f, f2: f * 1.06, dur: 0.12, vol: 0.05, type: "sine", delay: i * 0.05 }));
    rumble(70, 0.5, 0.2);
    rumble(90, 0.6, 0.3, 130);
  },
  unlove: () => {
    blip({ f: 520, f2: 330, dur: 0.16, vol: 0.05, type: "sine" });
    rumble(60, 0.2, 0);
  },
  win: () => {
    [523, 659, 784, 1047].forEach((f, i) => blip({ f, dur: 0.14, vol: 0.045, type: "sine", delay: i * 0.075 }));
    rumble(520, 0.8, 1);
  },
  golden: () => {
    [784, 988, 1175, 1568, 1976, 2349].forEach((f, i) => blip({ f, f2: f * 1.01, dur: 0.18, vol: 0.05, type: "sine", delay: i * 0.06 }));
    [523, 659, 784, 1047].forEach((f) => blip({ f, dur: 0.9, vol: 0.03, type: "sine", delay: 0.4 }));
    rumble(200, 0.6, 0.4);
    rumble(700, 1, 1, 380);
  },
  launch: () => {
    blip({ f: 660, dur: 0.05, vol: 0.05, type: "sine" });
    blip({ f: 990, dur: 0.09, vol: 0.05, type: "sine", delay: 0.055 });
    rumble(250, 0.5, 0.9);
  },
};
