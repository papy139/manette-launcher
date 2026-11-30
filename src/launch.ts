/** Lancer un jeu : Rust choisit la source et construit l'URI (le front n'envoie que l'id). */
import { invoke } from "@tauri-apps/api/core";
import { useStore } from "./store";
import type { Game } from "./types";

export function launchGame(g: Game): void {
  const { showToast } = useStore.getState();
  invoke("launch_game", { gameId: g.id }).then(
    () => showToast(`Lancement de ${g.name}`),
    () => showToast("Impossible de lancer ce jeu"),
  );
}
