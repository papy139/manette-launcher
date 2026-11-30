/**
 * Entrées manette + clavier -> actions de navigation.
 *
 * Sous Windows, Tauri affiche l'UI dans WebView2 (Chromium) où l'API Gamepad
 * du navigateur gère bien les manettes XInput (manettes « compatibles Xbox »). Pas
 * besoin de lire la manette côté Rust. Si Linux revient un jour, on branchera
 * gilrs (Rust) sur ces mêmes actions sans toucher à l'UI.
 */

export type Action =
  | "nav:up" | "nav:down" | "nav:left" | "nav:right"
  | "confirm" | "back" | "menu"
  | "tab-prev" | "tab-next" | "filter" | "search";

type Listener = (a: Action) => void;
const listeners = new Set<Listener>();

/** S'abonne aux actions. Renvoie la fonction de désabonnement (pratique dans un useEffect). */
export function onAction(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const emit = (a: Action) => listeners.forEach((fn) => fn(a));

// Boutons du « standard mapping » W3C (disposition Xbox) -> actions.
const BUTTONS: Partial<Record<number, Action>> = {
  0: "confirm",  // A
  1: "back",     // B
  2: "search",   // X
  3: "filter",   // Y
  4: "tab-prev", // LB
  5: "tab-next", // RB
  9: "menu",     // Start
  12: "nav:up", 13: "nav:down", 14: "nav:left", 15: "nav:right", // croix
};

// Réglages à ajuster selon la manette et le ressenti.
const STICK_DEADZONE = 0.5;  // au-delà, le stick gauche compte comme une direction
const REPEAT_DELAY = 400;    // ms avant que la direction maintenue se répète
const REPEAT_RATE = 110;     // ms entre deux répétitions

/** Actions actuellement enfoncées sur toutes les manettes branchées. */
function pressedActions(): Set<Action> {
  const out = new Set<Action>();
  for (const pad of navigator.getGamepads()) {
    if (!pad) continue;
    pad.buttons.forEach((b, i) => {
      const a = BUTTONS[i];
      if (a && b.pressed) out.add(a);
    });
    const [x = 0, y = 0] = pad.axes;
    if (x < -STICK_DEADZONE) out.add("nav:left");
    if (x > STICK_DEADZONE) out.add("nav:right");
    if (y < -STICK_DEADZONE) out.add("nav:up");
    if (y > STICK_DEADZONE) out.add("nav:down");
  }
  return out;
}

/**
 * Démarre la boucle de lecture (une fois par image). Une action est émise à
 * l'appui ; les directions maintenues se répètent, les boutons non.
 */
export function startInput(): () => void {
  const heldSince = new Map<Action, number>(); // action -> instant du prochain envoi
  let raf = 0;

  const tick = (now: number) => {
    // Fenêtre sans focus (un jeu est lancé par-dessus) : on ignore la manette,
    // sinon les appuis en jeu feraient naviguer le launcher en arrière-plan.
    const pressed = document.hasFocus() ? pressedActions() : new Set<Action>();
    for (const a of pressed) {
      const next = heldSince.get(a);
      if (next === undefined) {
        emit(a);
        heldSince.set(a, now + REPEAT_DELAY);
      } else if (a.startsWith("nav:") && now >= next) {
        emit(a);
        heldSince.set(a, now + REPEAT_RATE);
      }
    }
    for (const a of heldSince.keys()) if (!pressed.has(a)) heldSince.delete(a);
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  // Clavier : chaque bouton de la manette a son équivalent, pour tout tester sans manette.
  // La répétition des flèches est gérée par l'OS (auto-repeat).
  const KEYS: Partial<Record<string, Action>> = {
    ArrowUp: "nav:up", ArrowDown: "nav:down", ArrowLeft: "nav:left", ArrowRight: "nav:right",
    Enter: "confirm", Escape: "back", Backspace: "back",
    q: "tab-prev", e: "tab-next", f: "filter", "/": "search", m: "menu",
  };
  const onKey = (e: KeyboardEvent) => {
    // Pendant la saisie dans un champ texte, les lettres servent à écrire.
    if (e.target instanceof HTMLInputElement && e.key.length === 1) return;
    const a = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (!a || (e.repeat && !a.startsWith("nav:"))) return; // seules les flèches se répètent
    e.preventDefault();
    emit(a);
  };
  window.addEventListener("keydown", onKey);

  return () => { cancelAnimationFrame(raf); window.removeEventListener("keydown", onKey); };
}
