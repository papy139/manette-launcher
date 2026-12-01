import { useEffect, useState, type CSSProperties } from "react";
import { isDark } from "../accent";
import { CDN } from "../media";
import type { Game } from "../types";

export function Ident({ game, id, className = "" }: { game: Game; id?: string; className?: string }) {
  const appid = game.steamAppId;
  const [state, setState] = useState<"loading" | "ok" | "dark" | "none">(appid ? "loading" : "none");
  useEffect(() => setState(appid ? "loading" : "none"), [game.id, appid]);
  return (
    <div id={id} className={`ident ${state === "none" ? "nologo" : ""} ${className}`} style={{ "--len": Math.max(8, [...game.name].length) } as CSSProperties}>
      {appid && (
        <img
          key={game.id}
          crossOrigin="anonymous"
          alt={game.name}
          src={CDN(appid) + "logo.png"}
          className={state === "ok" ? "ok" : state === "dark" ? "ok dark" : ""}
          onLoad={(e) => setState(isDark(e.currentTarget) ? "dark" : "ok")}
          onError={() => setState("none")}
        />
      )}
      <h1>{game.name}</h1>
    </div>
  );
}
