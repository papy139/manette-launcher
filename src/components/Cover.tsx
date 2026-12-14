import { memo, useRef, useState, type CSSProperties } from "react";
import { fallbackArt, gameArt, retryArt, type ArtKind } from "../art";
import type { Game } from "../types";
import { DefaultArt } from "./DefaultArt";
import { SpacewarArt } from "./SpacewarArt";
import { isSpacewar } from "../spacewar";
import { Stores } from "./Stores";

type ArtProps = { game: Game; kind: ArtKind; cors?: boolean };

export function GameArt(p: ArtProps) {
  return <ArtImg key={gameArt(p.game, p.kind) ?? ""} {...p} />;
}

function ArtImg({ game, kind, cors }: ArtProps) {
  // Les hooks doivent rester avant tout retour anticipé (règles des hooks React).
  const appid = game.steamAppId;
  const [src, setSrc] = useState(gameArt(game, kind));
  const attempts = useRef(0);
  const onError = () => {
    const failed = src;
    setSrc(null);
    if (!failed || attempts.current >= 3) return;
    attempts.current += 1;
    // Autre visuel du magasin déjà en base (Epic, Xbox, ou secours précédent).
    const alt = kind === "header" ? game.epicWide : game.epicTall;
    if (alt && alt !== failed) return setSrc(alt);
    const step = appid ? retryArt(appid, kind, failed) : Promise.resolve(null);
    void step.then((u) => {
      if (u && u !== failed) return setSrc(u);
      void fallbackArt(game.id, kind).then((v) => {
        if (v && v !== failed) setSrc(v);
      });
    });
  };
  if (isSpacewar(game)) return <SpacewarArt />;
  if (!src) return <DefaultArt game={game} />;
  return <img crossOrigin={cors ? "anonymous" : undefined} loading="lazy" decoding="async" alt={game.name} src={src} onError={onError} />;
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
        <GameArt key={game.id} game={game} kind="library_capsule" />
        <Stores game={game} />
      </div>
    );
  },
  (a, b) => a.game === b.game && a.focused === b.focused && (Object.keys(a.style) as (keyof CSSProperties)[]).every((k) => a.style[k] === b.style[k]),
);
