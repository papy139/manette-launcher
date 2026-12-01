/**
 * Jaquette verticale de la bibliothèque, avec le logo de sa provenance. Sans image (ou sans appid
 * Steam) : jaquette par défaut. Image classique introuvable : on demande la vraie adresse (art.ts).
 */
import { useEffect, useState, type CSSProperties } from "react";
import { artUrl, retryArt } from "../art";
import type { Game } from "../types";
import { DefaultArt } from "./DefaultArt";
import { Stores } from "./Stores";

interface Props { game: Game; focused: boolean; style: CSSProperties; onHover: () => void; onClick: () => void }

export function Cover({ game, focused, style, onHover, onClick }: Props) {
  const appid = game.steamAppId;
  const [src, setSrc] = useState(appid ? artUrl(appid, "library_capsule") : null);
  useEffect(() => setSrc(appid ? artUrl(appid, "library_capsule") : null), [appid]);
  const onError = () => {
    const failed = src;
    setSrc(null);
    if (appid && failed) void retryArt(appid, "library_capsule", failed).then((u) => { if (u) setSrc(u); });
  };
  return (
    <div className={`card${focused ? " focus" : ""}`} style={style} onMouseEnter={onHover} onClick={onClick}>
      {src ? (
        // crossOrigin : même requête que celle qui lit les couleurs (l'image n'est téléchargée qu'une fois)
        <img crossOrigin="anonymous" loading="lazy" alt={game.name} src={src} onError={onError} />
      ) : (
        <DefaultArt game={game} />
      )}
      <Stores stores={game.stores} />
    </div>
  );
}
