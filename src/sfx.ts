/**
 * Sons d'interface générés (Web Audio), aucun fichier.
 * Courts (20-140 ms), doux : aigus pour avancer, graves pour reculer (comme sur les consoles).
 */
import { useStore } from "./store";

let ctx: AudioContext | null = null;

/** Crée le contexte audio (à la première action de l'utilisateur). */
export function unlockAudio(): void {
  ctx ??= new AudioContext();
  if (ctx.state === "suspended") void ctx.resume();
}

interface Blip { f: number; f2?: number; dur: number; vol: number; type?: OscillatorType; delay?: number }
function blip({ f, f2 = f, dur, vol, type = "triangle", delay = 0 }: Blip): void {
  const { ui, volume } = useStore.getState().settings;
  if (!ui || !ctx) return;
  const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  o.frequency.exponentialRampToValueAtTime(f2, t + dur);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol * volume, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

export const SFX: Record<"move" | "rail" | "edge" | "ok" | "back" | "toggle" | "tick" | "win", () => void> = {
  move: () => blip({ f: 1500, f2: 1250, dur: 0.03, vol: 0.03 }),
  rail: () => blip({ f: 950, f2: 760, dur: 0.045, vol: 0.035 }),
  edge: () => blip({ f: 190, f2: 150, dur: 0.06, vol: 0.05, type: "sine" }),
  ok: () => { blip({ f: 660, dur: 0.05, vol: 0.05, type: "sine" }); blip({ f: 990, dur: 0.09, vol: 0.05, type: "sine", delay: 0.055 }); },
  back: () => { blip({ f: 740, dur: 0.045, vol: 0.045, type: "sine" }); blip({ f: 494, dur: 0.08, vol: 0.045, type: "sine", delay: 0.05 }); },
  toggle: () => blip({ f: 1180, f2: 1480, dur: 0.05, vol: 0.04 }),
  tick: () => blip({ f: 2100, f2: 1900, dur: 0.018, vol: 0.025, type: "square" }),
  win: () => [523, 659, 784, 1047].forEach((f, i) => blip({ f, dur: 0.14, vol: 0.045, type: "sine", delay: i * 0.075 })),
};
