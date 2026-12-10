import { useStore } from "../store";
import { Glyph, type Prompt } from "./Glyph";
import { t } from "../i18n";

export function Legend() {
  const screen = useStore((s) => s.screen);
  const qmOpen = useStore((s) => s.qmOpen);
  const confirm = useStore((s) => s.confirm);
  const device = useStore((s) => s.device);
  const libAdd = useStore((s) => s.libAdd);
  const tabsFocus = useStore((s) => s.tabsFocus);
  let items: [Prompt, string][] = tabsFocus
    ? [
        ["a", "Ouvrir"],
        ["b", "Retour"],
      ]
    : confirm
      ? [
          ["a", "Valider"],
          ["b", "Annuler"],
        ]
      : qmOpen
        ? [
            ["a", "Changer"],
            ["b", "Fermer"],
          ]
        : screen === "rand"
          ? [
              ["a", "Lancer le dé"],
              ["x", "Rechercher"],
              ["menu", "Paramètres"],
            ]
          : screen === "page"
            ? [
                ["a", "Valider"],
                ["b", "Retour"],
              ]
            : libAdd
              ? [
                  ["a", "Ajouter un jeu"],
                  ["x", "Rechercher"],
                  ["menu", "Paramètres"],
                ]
              : [
                  ["a", "Jouer"],
                  ["y", "Fiche"],
                  ["x", "Rechercher"],
                  ["menu", "Paramètres"],
                ];
  if (device === "mouse" && !qmOpen && !confirm && screen !== "page" && screen !== "rand" && screen !== "stats")
    items = [
      ["a", "Fiche"],
      ["b", "Retour"],
      ["x", "Rechercher"],
      ["menu", "Paramètres"],
    ];
  const click = (a: Prompt) => {
    const s = useStore.getState();
    if (a === "x") s.setSearch(true);
    if (a === "menu") s.setQm(true);
  };
  return (
    <footer id="legend">
      {items.map(([a, label]) => (
        <span key={a} className={a === "x" || a === "menu" ? "click" : ""} onClick={() => click(a)}>
          <Glyph a={a} />
          {t(label)}
        </span>
      ))}
    </footer>
  );
}
