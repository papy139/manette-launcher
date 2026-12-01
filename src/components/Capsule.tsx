/**
 * Vignette paysage de l'accueil (image « header » de Steam), avec l'étiquette qui dit pourquoi
 * elle est là. Version « dé » à la fin de « Pour ce soir ». Sans image : carte avec le nom.
 */
import { useEffect, useState, type CSSProperties } from "react";
import { ICONS } from "../icons";
import { CDN } from "../media";
import { DefaultArt } from "./DefaultArt";
import type { Item } from "../rails";
import type { Game } from "../types";

interface Props {
  item: Item;
  game: Game | null; // pour le dé : le jeu tiré (null avant le premier tirage)
  index: number;
  focused: boolean;
  rolling: boolean;
  onHover: () => void;
  onClick: () => void;
}

export function Capsule({ item, game, index, focused, rolling, onHover, onClick }: Props) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [game?.id]);
  const label = item.dice ? (rolling ? "Le dé tourne…" : "Le dé a choisi") : item.why;
  return (
    <div
      className={`card cap${item.dice ? " dice" : ""}${item.dice && game ? " rolled" : ""}${focused ? " focus" : ""}`}
      style={{ "--i": index } as CSSProperties}
      onMouseEnter={onHover}
      onClick={onClick}
    >
      {!game ? (
        <span className="die">{ICONS.dice}Au hasard</span>
      ) : game.steamAppId && !failed ? (
        <img alt={game.name} src={CDN(game.steamAppId) + "header.jpg"} onError={() => setFailed(true)} />
      ) : (
        <DefaultArt game={game} />
      )}
      {game && label && <span className="why">{label}</span>}
    </div>
  );
}
