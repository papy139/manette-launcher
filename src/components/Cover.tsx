import { useState, type CSSProperties } from "react";
import { artUrl, retryArt, type ArtKind } from "../art";
import type { Game } from "../types";
import { DefaultArt } from "./DefaultArt";
import { Stores } from "./Stores";

export function GameArt({ game, kind, cors }: { game: Game; kind: ArtKind; cors?: boolean }) {
  const appid = game.steamAppId;
  const [src, setSrc] = useState(appid ? artUrl(appid, kind) : null);
  const onError = () => {
    const failed = src;
    setSrc(null);
    if (appid && failed) void retryArt(appid, kind, failed).then((u) => { if (u) setSrc(u); });
  };
  if (!src) return <DefaultArt game={game} />;
  return <img crossOrigin={cors ? "anonymous" : undefined} loading={cors ? "lazy" : undefined} alt={game.name} src={src} onError={onError} />;
}

interface Props { game: Game; focused: boolean; style: CSSProperties; onHover: () => void; onClick: () => void }

export function Cover({ game, focused, style, onHover, onClick }: Props) {
  return (
    <div className={`card${focused ? " focus" : ""}`} style={style} onMouseEnter={onHover} onClick={onClick}>
      <GameArt key={game.id} game={game} kind="library_capsule" cors />
      <Stores game={game} />
    </div>
  );
}
