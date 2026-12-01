import { SFX } from "./sfx";

export function bump(el: Element | null | undefined, dir: "up" | "down" | "left" | "right"): void {
  SFX.edge();
  if (!el) return;
  const cls = "bump-" + dir;
  el.classList.remove(cls);
  void (el as HTMLElement).offsetWidth;
  el.classList.add(cls);
  setTimeout(() => el.classList.remove(cls), 200);
}

export function press(el: Element | null | undefined): void {
  if (!el) return;
  el.classList.add("press");
  setTimeout(() => el.classList.remove("press"), 120);
}
