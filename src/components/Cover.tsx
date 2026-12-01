/** Jaquette verticale de la bibliothèque. Sans image (ou sans appid Steam) : carte avec le nom. */
import { useState, type CSSProperties } from "react";
import { CDN } from "../media";
import { DefaultArt } from "./DefaultArt";
import type { Game } from "../types";

interface Props { game: Game; focused: boolean; style: CSSProperties; onHover: () => void; onClick: () => void }

export function Cover({ game, focused, style, onHover, onClick }: Props) {
  const [failed, setFailed] = useState(false);
  const appid = game.steamAppId;
  return (
    <div className={`card${focused ? " focus" : ""}`} style={style} onMouseEnter={onHover} onClick={onClick}>
      {appid && !failed ? (
        // crossOrigin : même requête que celle qui lit les couleurs (l'image n'est téléchargée qu'une fois)
        <img crossOrigin="anonymous" loading="lazy" alt={game.name} src={CDN(appid) + "library_600x900.jpg"} onError={() => setFailed(true)} />
      ) : (
        <DefaultArt game={game} />
      )}
    </div>
  );
}
