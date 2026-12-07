import { t } from "./i18n";
import { SFX } from "./sfx";
import { useStore } from "./store";
import type { Game } from "./types";

export function launchGame(g: Game): void {
  if (g.egg) return;
  const s = useStore.getState();
  if (s.running.includes(g.id)) { SFX.edge(); return s.showToast(t("{game} est déjà lancé", { game: g.name })); }
  s.setConfirm(g);
}
