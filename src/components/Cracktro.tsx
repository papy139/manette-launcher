import { useEffect, useRef, useState } from "react";
import { currentDevice, getInputScope, onAction, setInputScope } from "../input";
import { moveInRow } from "../nav";
import { audioCtx, SFX } from "../sfx";
import { trailerAudible } from "../media";
import { useStore } from "../store";
import { Glyph } from "./Glyph";
import { t } from "../i18n";
import type { Game } from "../types";

const ROOTS = [45, 41, 48, 43];
const CHORDS = [[57, 60, 64], [53, 57, 60], [55, 60, 64], [55, 59, 62]];
const HOOK: [number, number, number][] = [
  [0, 76, 3], [3, 74, 3], [6, 72, 2], [8, 69, 4], [12, 72, 2], [14, 74, 2],
  [16, 76, 6], [22, 77, 2], [24, 76, 2], [26, 74, 2], [28, 72, 4],
  [32, 79, 3], [35, 76, 3], [38, 72, 2], [40, 76, 4], [44, 79, 2], [46, 81, 2],
  [48, 83, 4], [52, 81, 2], [54, 79, 2], [56, 74, 6], [62, 71, 2],
];
const hz = (n: number) => 440 * 2 ** ((n - 69) / 12);

export function chiptune(): () => void {
  const ctx = audioCtx();
  if (!ctx) return () => {};
  const out = ctx.createGain();
  out.gain.value = 0;
  const comp = ctx.createDynamicsCompressor();
  out.connect(comp).connect(ctx.destination);
  const echo = ctx.createDelay(1), fb = ctx.createGain();
  echo.delayTime.value = 0.375;
  fb.gain.value = 0.35;
  echo.connect(fb).connect(echo);
  echo.connect(out);
  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  noise.getChannelData(0).forEach((_, k, d) => { d[k] = Math.random() * 2 - 1; });

  const synth = (f: number, t: number, d: number, v: number, type: OscillatorType, cut: number, dest: AudioNode = out, attack = 0.005) => {
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), lp = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = o2.type = type;
    o.frequency.value = f;
    o2.frequency.value = f * 1.006;
    lp.frequency.value = cut;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(lp); o2.connect(lp);
    lp.connect(g).connect(dest);
    o.start(t); o2.start(t);
    o.stop(t + d + 0.05); o2.stop(t + d + 0.05);
  };
  const hit = (t: number, d: number, v: number, hp: number) => {
    const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    n.buffer = noise;
    f.type = "highpass";
    f.frequency.value = hp;
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    n.connect(f).connect(g).connect(out);
    n.start(t);
    n.stop(t + d + 0.02);
  };
  const kick = (t: number) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    g.gain.setValueAtTime(0.9, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + 0.32);
  };

  const step = 60 / 116 / 4;
  let next = ctx.currentTime + 0.05, i = 0;
  const timer = window.setInterval(() => {
    const { bgm, volume, volBgm } = useStore.getState().settings;
    out.gain.setTargetAtTime(bgm ? 0.5 * volume * volBgm * (trailerAudible() ? 0.15 : 1) : 0, ctx.currentTime, 0.1);
    while (next < ctx.currentTime + 0.3) {
      const s = i % 16, bar = Math.floor(i / 16), c = bar % 4, chord = CHORDS[c]!;
      if (s % 4 === 0) kick(next);
      if (s === 4 || s === 12) { hit(next, 0.18, 0.35, 1200); synth(190, next, 0.08, 0.15, "triangle", 2000); }
      hit(next, s % 2 ? 0.05 : 0.03, s % 4 === 2 ? 0.12 : 0.05, 7000);
      if (s % 2 === 0) synth(hz(ROOTS[c]! + (s % 4 ? 12 : 0)), next, step * 1.8, 0.22, "sawtooth", 500);
      synth(hz(chord[[0, 1, 2, 1][s % 4]!]! + 12), next, step * 0.9, 0.05, "square", 2400, echo);
      if (s === 0) for (const n of chord) synth(hz(n), next, step * 16, 0.035, "sawtooth", 1200, out, 0.3);
      if (bar % 8 >= 4) {
        const n = HOOK.find(([at]) => at === i % 64);
        if (n) synth(hz(n[1]), next, step * n[2] + 0.1, 0.09, "sawtooth", 3000, echo, 0.01);
      }
      next += step;
      i++;
    }
  }, 60);
  return () => { clearInterval(timer); out.gain.setTargetAtTime(0, ctx.currentTime, 0.1); setTimeout(() => { out.disconnect(); echo.disconnect(); }, 600); };
}

function Stars() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current!, g = c.getContext("2d")!;
    const fit = () => { c.width = Math.round(innerWidth / 2); c.height = Math.round(innerHeight / 2); };
    fit();
    addEventListener("resize", fit);
    const stars = Array.from({ length: 140 }, () => ({ x: Math.random(), y: Math.random(), z: 0.2 + Math.random() * 0.8 }));
    let raf = 0;
    const draw = () => {
      const W = c.width, H = c.height;
      g.fillStyle = "rgba(2, 3, 6, 0.4)";
      g.fillRect(0, 0, W, H);
      for (const st of stars) {
        st.x -= 0.0022 * st.z;
        if (st.x < 0) { st.x = 1; st.y = Math.random(); }
        g.fillStyle = `rgba(220, 230, 255, ${st.z})`;
        g.fillRect(st.x * W, st.y * H, st.z * 2, st.z * 2);
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); removeEventListener("resize", fit); };
  }, []);
  return <canvas id="crack" ref={canvas} />;
}

export function readMore(g: Game): void {
  const s = useStore.getState();
  if (g.egg === undefined || !s.settings.eggs) return s.setReader(true);
  if (document.body.classList.contains("glitch")) return;
  document.body.classList.add("glitch");
  setTimeout(() => {
    document.body.classList.remove("glitch");
    useStore.getState().setOpt({ eggFound: true });
    useStore.getState().setEgg(true);
  }, 2000);
}

type EggItem = "rgb" | "chip" | "quit";
const ITEMS: EggItem[] = ["rgb", "chip", "quit"];
const LABEL: Record<EggItem, string> = { rgb: "Thème RGB", chip: "Musique secrète", quit: "Fermer" };

export function EggMenu() {
  const settings = useStore((s) => s.settings);
  const hours = useStore((s) => Math.round((s.allGames.find((g) => g.egg !== undefined)?.egg ?? 0) / 3600));
  const [sel, setSel] = useState(0);
  const latest = useRef(sel);
  latest.current = sel;

  const act = (it: EggItem) => {
    const s = useStore.getState();
    if (it === "quit") { SFX.back(); return s.setEgg(false); }
    SFX.toggle();
    s.setOpt({ [it]: !s.settings[it] });
  };

  useEffect(() => {
    const prev = getInputScope();
    setInputScope("egg");
    const off = onAction((a) => {
      if (a === "b") { SFX.back(); return useStore.getState().setEgg(false); }
      if (a === "up" || a === "down") {
        const n = moveInRow(latest.current, ITEMS.length, a === "up" ? -1 : 1);
        if (n === null) return SFX.edge();
        SFX.move();
        setSel(n);
      } else if (a === "a") act(ITEMS[latest.current]!);
    }, "egg");
    return () => { off(); setInputScope(prev); };
  }, []);

  return (
    <div id="eggMenu">
      <Stars />
      <div className="emBox">
        <h2>Spacewar</h2>
        <p className="emRow emTime"><span>{t("Temps de jeu")}</span><i /><b>{hours} h</b></p>
        {ITEMS.map((it, i) => (
          <p key={it} className={`emRow${i === sel ? " sel" : ""}`}
            onMouseEnter={() => { if (currentDevice() === "mouse" && i !== sel) { SFX.move(); setSel(i); } }}
            onClick={() => { setSel(i); act(it); }}>
            <span>{t(LABEL[it])}</span><i />{it !== "quit" && <b>{t(settings[it] ? "Activé" : "Désactivé")}</b>}
          </p>
        ))}
        <p className="emHint"><Glyph a="b" /> {t("pour revenir")}</p>
      </div>
    </div>
  );
}
