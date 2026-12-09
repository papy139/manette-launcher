import { memo, type CSSProperties } from "react";
import type { Item } from "../rails";
import { GameArt } from "./Cover";
import { Stores } from "./Stores";

interface Props {
  item: Item;
  index: number;
  focused: boolean;
  onHover: () => void;
  onClick: () => void;
}

export const Capsule = memo(
  function Capsule({ item, index, focused, onHover, onClick }: Props) {
    const game = item.game!;
    return (
      <div
        className={`card cap${item.tag ? ` ${item.tag}` : ""}${focused ? " focus" : ""}`}
        style={{ "--i": index } as CSSProperties}
        onMouseEnter={onHover}
        onClick={onClick}
      >
        <GameArt key={game.id} game={game} kind="header" />
        {item.why && <span className="why">{item.why}</span>}
        <Stores game={game} />
      </div>
    );
  },
  (a, b) => a.item.game === b.item.game && a.item.why === b.item.why && a.item.tag === b.item.tag && a.index === b.index && a.focused === b.focused,
);
