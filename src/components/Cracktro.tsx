import { useEffect, useRef } from "react";
import { audioCtx } from "../sfx";
import { useStore } from "../store";
import { locale, t } from "../i18n";

export const EGG_APPID = "480";

const SCROLL = "     SPACEWAR.EXE  ///  APPID 480  ///  UN JEU QUE PERSONNE N'A JAMAIS INSTALLE EXPRES  ///  "
  + "AUCUN BUG TROUVE, AUCUNE QUESTION POSEE  ///  SALUTATIONS A TOUS LES TESTEURS DU DIMANCHE  ///  "
  + "STEAM A TOUT NOTE  ///  NOUS AUSSI  ///  TOUCHE A POUR CONTINUER COMME SI DE RIEN N'ETAIT  ///  ";

const BASS = [45, 45, 57, 45, 41, 41, 53, 41, 48, 48, 60, 48, 43, 43, 55, 43];
const ARP = [[69, 72, 76], [65, 69, 72], [72, 76, 79], [67, 71, 74]];
const hz = (n: number) => 440 * 2 ** ((n - 69) / 12);

function chiptune(): () => void {
  const ctx = audioCtx();
  if (!ctx) return () => {};
  const out = ctx.createGain();
  out.gain.value = 0;
  out.connect(ctx.destination);
  const beep = (f: number, t: number, d: number, v: number, type: OscillatorType) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.value = f;
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + d + 0.02);
  };
  const step = 60 / 150 / 4;
  let next = ctx.currentTime + 0.05, i = 0;
  const timer = window.setInterval(() => {
    const { music, volume, volTrailer } = useStore.getState().settings;
    out.gain.setTargetAtTime(music ? 0.22 * volume * volTrailer : 0, ctx.currentTime, 0.05);
    while (next < ctx.currentTime + 0.25) {
      beep(hz(BASS[i % 16]!), next, step * 0.9, 0.5, "square");
      const chord = ARP[Math.floor(i / 16) % 4]!;
      beep(hz(chord[i % 3]! + 12), next, step * 0.6, 0.18, "square");
      if (i % 4 === 0) beep(90, next, 0.08, 0.6, "triangle");
      if (i % 8 === 4) beep(2400, next, 0.03, 0.12, "square");
      next += step;
      i++;
    }
  }, 60);
  return () => { clearInterval(timer); out.gain.setTargetAtTime(0, ctx.currentTime, 0.05); setTimeout(() => out.disconnect(), 400); };
}

export function Cracktro() {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const scroll = t(SCROLL);
    const c = canvas.current!, g = c.getContext("2d")!;
    const fit = () => { c.width = Math.round(innerWidth / 2); c.height = Math.round(innerHeight / 2); };
    fit();
    addEventListener("resize", fit);
    const stars = Array.from({ length: 160 }, () => ({ x: Math.random(), y: Math.random(), z: 0.2 + Math.random() * 0.8 }));
    let raf = 0;
    const t0 = performance.now();
    const draw = (now: number) => {
      const t = (now - t0) / 1000, W = c.width, H = c.height;
      g.fillStyle = "rgba(2, 4, 3, 0.35)";
      g.fillRect(0, 0, W, H);
      for (const s of stars) {
        s.x -= 0.0025 * s.z;
        if (s.x < 0) { s.x = 1; s.y = Math.random(); }
        g.fillStyle = `rgba(190, 255, 200, ${s.z})`;
        g.fillRect(s.x * W, s.y * H, s.z * 2.2, s.z * 2.2);
      }
      ["#39ff14", "#ff2bd6", "#00e5ff"].forEach((col, k) => {
        const y = H * 0.5 + Math.sin(t * 1.6 + k * 2.1) * H * 0.3;
        const grad = g.createLinearGradient(0, y - 10, 0, y + 10);
        grad.addColorStop(0, "transparent");
        grad.addColorStop(0.5, col);
        grad.addColorStop(1, "transparent");
        g.globalAlpha = 0.45;
        g.fillStyle = grad;
        g.fillRect(0, y - 10, W, 20);
        g.globalAlpha = 1;
      });
      const logo = "SPACEWAR";
      g.font = `900 ${Math.round(H * 0.16)}px Consolas, monospace`;
      g.textBaseline = "middle";
      const lw = g.measureText(logo).width / logo.length;
      const glitch = Math.sin(t * 7.3) > 0.985;
      [...logo].forEach((ch, k) => {
        const x = W * 0.55 + (k - logo.length / 2) * lw;
        const y = H * 0.32 + Math.sin(t * 3 + k * 0.6) * H * 0.04;
        if (glitch) {
          g.fillStyle = "#ff0040"; g.fillText(ch, x - 4, y);
          g.fillStyle = "#00e5ff"; g.fillText(ch, x + 4, y);
        }
        g.fillStyle = `hsl(${(t * 80 + k * 25) % 360}, 100%, 62%)`;
        g.fillText(ch, x, y);
      });
      g.font = `700 ${Math.round(H * 0.055)}px Consolas, monospace`;
      const cw = g.measureText("M").width, off = (t * 140) % (scroll.length * cw);
      for (let k = 0; k < scroll.length; k++) {
        const x = W - off + k * cw;
        if (x < -cw || x > W) continue;
        g.fillStyle = "#c8ffd0";
        g.fillText(scroll[k]!, x, H * 0.84 + Math.sin(t * 4 + x * 0.02) * H * 0.03);
      }
      if (Math.random() < 0.04) {
        const y = Math.random() * H, h = 4 + Math.random() * 18;
        g.drawImage(c, 0, y, W, h, (Math.random() - 0.5) * 40, y, W, h);
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    const stop = chiptune();
    return () => { cancelAnimationFrame(raf); removeEventListener("resize", fit); stop(); };
  }, []);

  return <canvas id="crack" ref={canvas} />;
}

export function EggPitch({ hours }: { hours: number }) {
  const lines = [
    t("Spacewar n'est pas vraiment un jeu."),
    t("C'est l'application de test que Valve fournit aux développeurs. Appid 480. Personne n'y joue."),
    t("Et pourtant, Steam a compté {h} heures. Sur ton compte.", { h: hours.toLocaleString(locale()) }),
    t("On ne posera pas de questions."),
    t("Steam, peut-être."),
  ];
  return (
    <div id="eggPitch">
      {lines.map((l, i) => <p key={i} style={{ animationDelay: `${0.4 + i * 1.1}s` }}>{l}</p>)}
    </div>
  );
}
