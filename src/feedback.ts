/** Petits retours visuels communs : rebond quand on bute contre un bord, enfoncement d'un bouton. */
import { SFX } from "./sfx";

/** Bord atteint : petit rebond de 160 ms + son grave (docs/DA.md, « Focus »). */
export function bump(el: Element | null | undefined, dir: "up" | "down" | "left" | "right"): void {
  SFX.edge();
  if (!el) return;
  const cls = "bump-" + dir;
  el.classList.remove(cls);
  void (el as HTMLElement).offsetWidth; // relance l'animation
  el.classList.add(cls);
  setTimeout(() => el.classList.remove(cls), 200);
}

/** Appui : l'élément s'enfonce un instant (100 ms). */
export function press(el: Element | null | undefined): void {
  if (!el) return;
  el.classList.add("press");
  setTimeout(() => el.classList.remove("press"), 120);
}
