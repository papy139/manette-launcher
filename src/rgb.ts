import { setPrism } from "./fx";

const PERIOD = 16000;
const ICONS = ":is(.fact, #sections *, #legend span, .qi, #top) :is(svg, i.g)";

export const waveAt = (): number => ((performance.now() % PERIOD) / PERIOD) * 2 * innerWidth;

export function hueAt(x: number, y: number, p = waveAt()): number {
  const f = (x - p + 0.268 * y) / (2 * innerWidth);
  return Math.round(360 * (f - Math.floor(f)));
}

export function startRgb(): () => void {
  const body = document.body;
  const tick = () => {
    const p = waveAt();
    body.style.setProperty("--rgbx", `${Math.round(p - 2 * innerWidth)}px`);
    body.style.setProperty("--accent", `hsl(${hueAt(innerWidth * 0.1, innerHeight * 0.75, p)} 100% 62%)`);
    for (const el of document.querySelectorAll<SVGElement | HTMLElement>(ICONS)) {
      const r = el.getBoundingClientRect();
      if (r.width) el.style.color = `hsl(${hueAt(r.x + r.width / 2, r.y + r.height / 2, p)} 100% 62%)`;
    }
  };
  tick();
  const timer = window.setInterval(tick, 66);
  setPrism(true);
  return () => {
    clearInterval(timer);
    setPrism(false);
    body.style.removeProperty("--rgbx");
    body.style.removeProperty("--accent");
    for (const el of document.querySelectorAll<SVGElement | HTMLElement>(ICONS)) el.style.color = "";
  };
}
