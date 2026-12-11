import { invoke } from "@tauri-apps/api/core";
import { ask } from "./components/Ask";
import { t } from "./i18n";
import { otherRunning } from "./running";
import { LABELS } from "./components/Stores";
import { SFX } from "./sfx";
import { useStore } from "./store";
import type { Game } from "./types";

export function openStorePage(g: Game, store?: string): void {
  const toast = useStore.getState().showToast;
  const picked = store ?? g.stores.split(",").find(Boolean) ?? "";
  const nom = t(LABELS[picked] ?? picked);
  SFX.ok();
  invoke<boolean>("open_store", { gameId: g.id, store }).then(
    (wait) => {
      // Epic doit démarrer : message dédié. Sinon on annonce simplement le magasin ouvert.
      toast(wait ? t("Epic Games s'ouvre, patiente un instant…") : nom ? t("{store} s'ouvre…", { store: nom }) : t("Page du magasin ouverte"));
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
  const others = otherRunning(s.running, s.allGames, g.id);
  if (others.length) {
    const text =
      others.length === 1
        ? t("{game} est en cours. Lancer {next} quand même ?", { game: others[0]!, next: g.name })
        : t("{n} jeux sont en cours. Lancer {next} quand même ?", { n: others.length, next: g.name });
    SFX.ok();
    ask({
      title: t("Un jeu est déjà lancé"),
      text,
      yes: t("Lancer quand même"),
      onYes: () => useStore.getState().setConfirm(g),
    });
    return;
  }
  s.setConfirm(g);
}
