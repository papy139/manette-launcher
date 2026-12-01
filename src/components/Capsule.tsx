import type { CSSProperties } from "react";
import { ICONS } from "../icons";
import { GameArt } from "./Cover";
import { Stores } from "./Stores";
import type { Item } from "../rails";
import type { Game } from "../types";

interface Props {
  item: Item;
  game: Game | null;
  index: number;
  focused: boolean;
  rolling: boolean;
  onHover: () => void;
  onClick: () => void;
}

export function Capsule({ item, game, index, focused, rolling, onHover, onClick }: Props) {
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
      ) : (
        <GameArt key={game.id} game={game} kind="header" />
      )}
      {game && label && <span className="why">{label}</span>}
      {game && <Stores game={game} />}
    </div>
  );
}
