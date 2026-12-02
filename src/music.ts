import { trailerAudible } from "./media";
import { audioCtx } from "./sfx";
import { useStore } from "./store";

const CHORDS = [
  [53, 57, 60, 64],
  [52, 55, 59, 62],
  [50, 53, 57, 60, 64],
  [48, 52, 55, 59],
];
const SCALE = [69, 72, 74, 76, 79, 81, 84];
const BAR = 4.8;
const hz = (n: number) => 440 * 2 ** ((n - 69) / 12);

let out: GainNode | null = null;
let echo: DelayNode | null = null;
let next = 0;
let bar = 0;
let timer = 0;

function setup(ctx: AudioContext) {
  out = ctx.createGain();
  out.gain.value = 0;
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 1800;
  out.connect(lp).connect(ctx.destination);
  echo = ctx.createDelay(1);
  echo.delayTime.value = 0.42;
  const fb = ctx.createGain();
  fb.gain.value = 0.38;
  echo.connect(fb).connect(echo);
  echo.connect(out);
}

function voice(ctx: AudioContext, f: number, t: number, dur: number, vol: number, type: OscillatorType, attack: number, dest: AudioNode) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.value = f;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(dest);
  o.start(t);
  o.stop(t + dur + 0.1);
}

function schedule(ctx: AudioContext) {
  while (next < ctx.currentTime + 1) {
    const chord = CHORDS[bar % CHORDS.length]!;
    for (const n of chord) {
      voice(ctx, hz(n), next, BAR + 1.6, 0.035, "triangle", 1.4, out!);
      voice(ctx, hz(n) * 1.004, next, BAR + 1.6, 0.02, "sine", 1.8, out!);
    }
    voice(ctx, hz(chord[0]! - 12), next, BAR, 0.07, "sine", 0.3, out!);
    for (let k = 0; k < 8; k++) {
      if (Math.random() < 0.32) voice(ctx, hz(SCALE[Math.floor(Math.random() * SCALE.length)]!), next + k * (BAR / 8), 1.2, 0.03, "sine", 0.01, echo!);
    }
    next += BAR;
    bar++;
  }
}

function tick() {
  const ctx = audioCtx();
  if (!ctx) return;
  const { settings: { bgm, volume, volBgm }, egg } = useStore.getState();
  const level = bgm && !egg && !(useStore.getState().settings.eggs && useStore.getState().settings.chip) ? volume * volBgm * (trailerAudible() ? 0.15 : 1) : 0;
  if (!out) setup(ctx);
  out!.gain.setTargetAtTime(level, ctx.currentTime, 0.6);
  if (level > 0) {
    if (next < ctx.currentTime) next = ctx.currentTime + 0.1;
    schedule(ctx);
  }
}

export function startMusic(): void {
  if (!timer) timer = window.setInterval(tick, 300);
}
