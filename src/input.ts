export type Action = "up" | "down" | "left" | "right" | "a" | "b" | "x" | "y" | "lb" | "rb" | "menu" | "sound";
export type Device = "pad" | "keys" | "mouse";
export const DIRS: readonly Action[] = ["up", "down", "left", "right"];

type Listener = (a: Action) => void;
type Entry = { fn: Listener; scope: string | null };
const listeners = new Set<Entry>();
let scope: string | null = null;
export const setInputScope = (s: string | null): void => { scope = s; };
export const getInputScope = (): string | null => scope;
const deviceListeners = new Set<(d: Device) => void>();

export function onAction(fn: Listener, only: string | null = null): () => void {
  const e = { fn, scope: only };
  listeners.add(e);
  return () => listeners.delete(e);
}
export function onDevice(fn: (d: Device) => void): () => void {
  deviceListeners.add(fn);
  return () => deviceListeners.delete(fn);
}
const emit = (a: Action) => listeners.forEach((e) => { if (e.scope === scope) e.fn(a); });

let device: Device = "keys";
let cursorTimer = 0;
export function setDevice(d: Device): void {
  if (d !== "mouse") {
    document.body.classList.add("nocursor");
    clearTimeout(cursorTimer);
  }
  if (d === device) return;
  device = d;
  document.body.dataset.input = d;
  deviceListeners.forEach((fn) => fn(d));
}
export const currentDevice = (): Device => device;

const BUTTONS: Partial<Record<number, Action>> = {
  0: "a", 1: "b", 2: "x", 3: "y", 4: "lb", 5: "rb", 8: "sound", 9: "menu",
  12: "up", 13: "down", 14: "left", 15: "right",
};
const KEYS: Partial<Record<string, Action>> = {
  ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right",
  Enter: "a", Escape: "b", Backspace: "b",
  f: "y", "/": "x", m: "menu", s: "sound", q: "lb", e: "rb",
};

const STICK_DEADZONE = 0.5;
const REPEAT_DELAY = 400;
const REPEAT_RATE = 110;

function pressedActions(): Set<Action> {
  const out = new Set<Action>();
  for (const pad of navigator.getGamepads()) {
    if (!pad) continue;
    pad.buttons.forEach((b, i) => {
      const a = BUTTONS[i];
      if (a && b.pressed) out.add(a);
    });
    const [x = 0, y = 0] = pad.axes;
    if (x < -STICK_DEADZONE) out.add("left");
    if (x > STICK_DEADZONE) out.add("right");
    if (y < -STICK_DEADZONE) out.add("up");
    if (y > STICK_DEADZONE) out.add("down");
  }
  return out;
}

export const padConnected = (): boolean => navigator.getGamepads().some(Boolean);

export function startInput(): () => void {
  const held = new Map<Action, number>();
  let raf = 0;
  const tick = (now: number) => {
    const pressed = document.hasFocus() ? pressedActions() : new Set<Action>();
    for (const a of pressed) {
      const next = held.get(a);
      if (next === undefined) {
        setDevice("pad");
        emit(a);
        held.set(a, now + REPEAT_DELAY);
      } else if (DIRS.includes(a) && now >= next) {
        emit(a);
        held.set(a, now + REPEAT_RATE);
      }
    }
    for (const a of held.keys()) if (!pressed.has(a)) held.delete(a);
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  const onKey = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement && !["Enter", "Escape", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    const a = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (!a || (e.repeat && !DIRS.includes(a))) return;
    e.preventDefault();
    setDevice("keys");
    emit(a);
  };
  const onMouse = (e: MouseEvent) => {
    if (Math.abs(e.movementX) + Math.abs(e.movementY) < 2) return;
    setDevice("mouse");
    document.body.classList.remove("nocursor");
    clearTimeout(cursorTimer);
    cursorTimer = window.setTimeout(() => document.body.classList.add("nocursor"), 2500);
  };
  const onContext = (e: MouseEvent) => {
    if (e.target instanceof HTMLInputElement) return;
    e.preventDefault();
    setDevice("mouse");
    emit("b");
  };
  addEventListener("keydown", onKey);
  addEventListener("mousemove", onMouse);
  addEventListener("contextmenu", onContext);
  return () => {
    removeEventListener("contextmenu", onContext);
    cancelAnimationFrame(raf);
    removeEventListener("keydown", onKey);
    removeEventListener("mousemove", onMouse);
  };
}
