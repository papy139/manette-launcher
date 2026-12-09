import { memo, useState, type CSSProperties } from "react";
import { gameArt, retryArt, type ArtKind } from "../art";
import type { Game } from "../types";
import { DefaultArt } from "./DefaultArt";
import { Stores } from "./Stores";

type ArtProps = { game: Game; kind: ArtKind; cors?: boolean };

export function GameArt(p: ArtProps) {
  return <ArtImg key={gameArt(p.game, p.kind) ?? ""} {...p} />;
}

function ArtImg({ game, kind, cors }: ArtProps) {
  const appid = game.steamAppId;
  const [src, setSrc] = useState(gameArt(game, kind));
  const onError = () => {
    const failed = src;
    setSrc(null);
    if (appid && failed)
      void retryArt(appid, kind, failed).then((u) => {
        if (u) setSrc(u);
      });
  };
  if (!src) return <DefaultArt game={game} />;
  return <img crossOrigin={cors ? "anonymous" : undefined} loading={cors ? "lazy" : undefined} alt={game.name} src={src} onError={onError} />;
}

interface Props {
  game: Game;
  focused: boolean;
  style: CSSProperties;
  onHover: () => void;
  onClick: () => void;
}

export const Cover = memo(
  function Cover({ game, focused, style, onHover, onClick }: Props) {
    return (
      <div className={`card${focused ? " focus" : ""}`} style={style} onMouseEnter={onHover} onClick={onClick}>
        <GameArt key={game.id} game={game} kind="library_capsule" cors />
        <Stores game={game} />
      </div>
    );
  },
  (a, b) => a.game === b.game && a.focused === b.focused && (Object.keys(a.style) as (keyof CSSProperties)[]).every((k) => a.style[k] === b.style[k]),
);
