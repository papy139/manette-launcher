/**
 * Jaquette par défaut d'un jeu sans image : une teinte propre au jeu (tirée de son nom, donc
 * toujours la même), ses initiales en grand, le magasin et le nom.
 */
import type { CSSProperties } from "react";
import type { Game } from "../types";

export function DefaultArt({ game }: { game: Game }) {
  const hue = [...game.name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 360;
  const initials = game.name
    .split(/[\s:\-–_.]+/)
    .map((w) => [...w][0] ?? "")
    .filter((c) => /[\p{L}\p{N}]/u.test(c))
    .slice(0, 2)
    .join("")
    .toUpperCase();
  return (
    <span className="ph" style={{ "--h": hue } as CSSProperties}>
      <i className="ph-mono" aria-hidden>{initials}</i>
      <small className="ph-store">{game.stores.split(",")[0]}</small>
      <b>{game.name}</b>
    </span>
  );
}
