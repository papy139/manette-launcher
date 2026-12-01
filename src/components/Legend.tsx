import { useStore } from "../store";
import { Glyph, type Prompt } from "./Glyph";
import { t } from "../i18n";

export function Legend() {
  const screen = useStore((s) => s.screen);
  const qmOpen = useStore((s) => s.qmOpen);
  const confirm = useStore((s) => s.confirm);
  const device = useStore((s) => s.device);
  let items: [Prompt, string][] =
    confirm ? [["a", "Valider"], ["b", "Annuler"]]
    : qmOpen ? [["a", "Changer"], ["b", "Fermer"]]
    : screen === "rand" ? [["a", "Lancer le dé"], ["menu", "Paramètres"], ["sound", "Son"]]
    : screen === "page" ? [["a", "Valider"], ["b", "Retour"], ["sound", "Son"]]
    : [["a", "Jouer"], ["y", "Fiche"], ["menu", "Paramètres"], ["sound", "Son"]];
  if (device === "mouse" && !qmOpen && !confirm && screen !== "page" && screen !== "rand") items = [["a", "Fiche"], ["b", "Retour"], ["menu", "Paramètres"], ["sound", "Son"]];
  return (
    <footer id="legend">
      {items.map(([a, label]) => <span key={a}><Glyph a={a} />{t(label)}</span>)}
    </footer>
  );
}
