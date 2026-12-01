/**
 * Vignette paysage de l'accueil (image « header » de Steam), avec l'étiquette qui dit pourquoi
 * elle est là et le logo de sa provenance. Version « dé » à la fin de « Pour ce soir ».
 * Sans image : jaquette par défaut. Image classique introuvable : vraie adresse (art.ts).
 */
import { useEffect, useState, type CSSProperties } from "react";
import { ICONS } from "../icons";
import { artUrl, retryArt } from "../art";
import { DefaultArt } from "./DefaultArt";
import { Stores } from "./Stores";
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
  const appid = game?.steamAppId ?? null;
  const [src, setSrc] = useState(appid ? artUrl(appid, "header") : null);
  useEffect(() => setSrc(appid ? artUrl(appid, "header") : null), [appid]);
  const onError = () => {
    const failed = src;
    setSrc(null);
    if (appid && failed) void retryArt(appid, "header", failed).then((u) => { if (u) setSrc(u); });
  };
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
      ) : src ? (
        <img alt={game.name} src={src} onError={onError} />
      ) : (
        <DefaultArt game={game} />
      )}
      {game && label && <span className="why">{label}</span>}
      {game && <Stores stores={game.stores} />}
    </div>
  );
}
