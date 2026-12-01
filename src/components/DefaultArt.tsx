import type { CSSProperties } from "react";
import type { Game } from "../types";
import { t } from "../i18n";

export function DefaultArt({ game }: { game: Game }) {
  const hue = [...game.name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 360;
  const initials = game.name
    .split(/[\s:\-–_.]+/)
    .map((w) => [...w][0] ?? "")
    .filter((c) => /[\p{L}\p{N}]/u.test(c))
    .slice(0, 2)
    .join("")
    .toUpperCase();
  if (game.steamAppId === "480") {
    return (
      <span className="ph egg">
        <i className="ph-mono" aria-hidden>480</i>
        <b>Spacewar</b>
        <small>{t("appid de test · aucune question")}</small>
      </span>
    );
  }
  return (
    <span className="ph" style={{ "--h": hue } as CSSProperties}>
      <i className="ph-mono" aria-hidden>{initials}</i>
      <b>{game.name}</b>
    </span>
  );
}
