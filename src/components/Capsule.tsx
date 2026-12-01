import type { CSSProperties } from "react";
import type { Item } from "../rails";
import { GameArt } from "./Cover";
import { Stores } from "./Stores";

interface Props { item: Item; index: number; focused: boolean; onHover: () => void; onClick: () => void }

export function Capsule({ item, index, focused, onHover, onClick }: Props) {
  const game = item.game!;
  return (
    <div className={`card cap${focused ? " focus" : ""}`} style={{ "--i": index } as CSSProperties} onMouseEnter={onHover} onClick={onClick}>
      <GameArt key={game.id} game={game} kind="header" />
      {item.why && <span className="why">{item.why}</span>}
      <Stores game={game} />
    </div>
  );
}
