import { useStore } from "./store";
import type { Game } from "./types";

export function launchGame(g: Game): void {
  if (g.egg) return;
  useStore.getState().setConfirm(g);
}
