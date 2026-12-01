/**
 * Entrées manette + clavier → actions, et détection de l'appareil utilisé.
 *
 * Sous Windows, l'interface tourne dans WebView2 (Chromium) : l'API Gamepad du navigateur
 * gère les manettes XInput. Noms des actions = boutons Xbox, pour que la légende suive.
 */

export type Action = "up" | "down" | "left" | "right" | "a" | "b" | "x" | "y" | "lb" | "rb" | "menu" | "sound";
export type Device = "pad" | "keys" | "mouse";
export const DIRS: readonly Action[] = ["up", "down", "left", "right"];

type Listener = (a: Action) => void;
const listeners = new Set<Listener>();
const deviceListeners = new Set<(d: Device) => void>();

/** S'abonne aux actions. Renvoie la fonction de désabonnement (pratique dans un useEffect). */
export function onAction(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
/** S'abonne au changement d'appareil (manette, clavier, souris). */
export function onDevice(fn: (d: Device) => void): () => void {
  deviceListeners.add(fn);
  return () => deviceListeners.delete(fn);
}
const emit = (a: Action) => listeners.forEach((fn) => fn(a));

// Appareil utilisé : on ne bascule que sur une vraie action. Le curseur se cache dès qu'on
// n'utilise plus la souris (2,5 s sans mouvement, ou un appui manette / clavier).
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

// Boutons du « standard mapping » W3C (disposition Xbox).
const BUTTONS: Partial<Record<number, Action>> = {
  0: "a", 1: "b", 2: "x", 3: "y", 4: "lb", 5: "rb", 8: "sound", 9: "menu",
  12: "up", 13: "down", 14: "left", 15: "right",
};
// Équivalents clavier de chaque bouton.
const KEYS: Partial<Record<string, Action>> = {
  ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right",
  Enter: "a", Escape: "b", Backspace: "b",
  f: "y", "/": "x", m: "menu", s: "sound", q: "lb", e: "rb",
};

// Réglages à ajuster selon la manette et le ressenti.
const STICK_DEADZONE = 0.5;
const REPEAT_DELAY = 400; // ms avant que la direction maintenue se répète
const REPEAT_RATE = 110; // ms entre deux répétitions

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

/** Une manette est-elle branchée ? (pour l'icône de la barre du haut) */
export const padConnected = (): boolean => navigator.getGamepads().some(Boolean);

/**
 * Démarre la lecture (une fois par image). Un appui émet une action ; seules les directions
 * maintenues se répètent. Fenêtre sans focus (un jeu lancé par-dessus) : manette ignorée.
 */
export function startInput(): () => void {
  const held = new Map<Action, number>(); // action -> instant du prochain envoi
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
    // on écrit dans un champ : seules Entrée, Échap et haut/bas gardent leur rôle de navigation
    if (e.target instanceof HTMLInputElement && !["Enter", "Escape", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    const a = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (!a || (e.repeat && !DIRS.includes(a))) return; // seules les flèches se répètent
    e.preventDefault();
    setDevice("keys");
    emit(a);
  };
  const onMouse = (e: MouseEvent) => {
    if (Math.abs(e.movementX) + Math.abs(e.movementY) < 2) return; // micro-mouvements ignorés
    setDevice("mouse");
    document.body.classList.remove("nocursor");
    clearTimeout(cursorTimer);
    cursorTimer = window.setTimeout(() => document.body.classList.add("nocursor"), 2500);
  };
  addEventListener("keydown", onKey);
  addEventListener("mousemove", onMouse);
  return () => {
    cancelAnimationFrame(raf);
    removeEventListener("keydown", onKey);
    removeEventListener("mousemove", onMouse);
  };
}
