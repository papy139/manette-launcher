/** Légende en bas à droite : les commandes utiles ici, avec les glyphes du dernier appareil utilisé. */
import { useStore } from "../store";
import { Glyph, type Prompt } from "./Glyph";

export function Legend() {
  const screen = useStore((s) => s.screen);
  const qmOpen = useStore((s) => s.qmOpen);
  const device = useStore((s) => s.device);
  let items: [Prompt, string][] =
    qmOpen ? [["a", "Changer"], ["b", "Fermer"]]
    : screen === "page" ? [["a", "Valider"], ["b", "Retour"], ["sound", "Son"]]
    : [["a", "Jouer"], ["y", "Fiche"], ["menu", "Paramètres"], ["sound", "Son"]];
  // À la souris, un clic sur une carte ouvre la fiche (on lance avec le bouton Jouer).
  if (device === "mouse" && !qmOpen && screen !== "page") items = [["a", "Fiche"], ["b", "Retour"], ["menu", "Paramètres"], ["sound", "Son"]];
  return (
    <footer id="legend">
      {items.map(([a, label]) => <span key={a}><Glyph a={a} />{label}</span>)}
    </footer>
  );
}
