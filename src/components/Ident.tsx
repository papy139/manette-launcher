import { useEffect, useState, type CSSProperties } from "react";
import { isDark, logoFit } from "../accent";
import { CDN } from "../media";
import type { Game } from "../types";

export function Ident({ game, id, className = "" }: { game: Game; id?: string; className?: string }) {
  const appid = game.steamAppId;
  const [state, setState] = useState<"loading" | "ok" | "dark" | "none">(appid ? "loading" : "none");
  const [fit, setFit] = useState<{ ratio: number; crop: string } | null>(null);
  useEffect(() => {
    setState(appid ? "loading" : "none");
    setFit(null);
  }, [game.id, appid]);
  return (
    <div id={id} className={`ident ${state === "none" ? "nologo" : ""} ${className}`} style={{ "--len": Math.max(8, [...game.name].length) } as CSSProperties}>
      {appid && (
        <img
          key={game.id}
          crossOrigin="anonymous"
          alt={game.name}
          src={CDN(appid) + "logo.png"}
          className={state === "ok" ? "ok" : state === "dark" ? "ok dark" : ""}
          style={fit ? ({ "--r": fit.ratio, objectViewBox: fit.crop } as CSSProperties) : undefined}
          onLoad={(e) => {
            setFit(logoFit(e.currentTarget));
            setState(isDark(e.currentTarget) ? "dark" : "ok");
          }}
          onError={() => setState("none")}
        />
      )}
      <h1>{game.name}</h1>
    </div>
  );
}
