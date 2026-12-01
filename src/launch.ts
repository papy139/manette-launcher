import { useStore } from "./store";
import type { Game } from "./types";

export function launchGame(g: Game): void {
  useStore.getState().setConfirm(g);
}
