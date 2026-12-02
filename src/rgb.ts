import { setPrism } from "./fx";
import { useStore } from "./store";

const PERIOD = 16000;

export function startRgb(): () => void {
  const body = document.body;
  const tick = () => {
    if (useStore.getState().asleep) return;
    const p = ((performance.now() % PERIOD) / PERIOD) * 2 * innerWidth;
    body.style.setProperty("--rgbx", `${Math.round(p - 2 * innerWidth)}px`);
  };
  tick();
  const timer = window.setInterval(tick, 50);
  setPrism(true);
  return () => {
    clearInterval(timer);
    setPrism(false);
    body.style.removeProperty("--rgbx");
  };
}
