import { invoke } from "@tauri-apps/api/core";
import { t } from "./i18n";
import { SFX } from "./sfx";
import { useStore } from "./store";
import type { Game } from "./types";

export function openStorePage(g: Game, store?: string): void {
  const toast = useStore.getState().showToast;
  SFX.ok();
  invoke<boolean>("open_store", { gameId: g.id, store }).then(
    (wait) => {
      if (wait) toast(t("Epic Games s'ouvre, patiente un instant…"));
    },
    () => toast(t("Impossible d'ouvrir la page du magasin")),
  );
}

export function launchGame(g: Game): void {
  if (g.egg) return;
  const s = useStore.getState();
  if (s.running.includes(g.id)) {
    SFX.edge();
    return s.showToast(t("{game} est déjà lancé", { game: g.name }));
  }
  s.setConfirm(g);
}
