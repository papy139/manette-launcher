import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState, type CSSProperties } from "react";
import type { Game } from "../types";

const icons = new Map<string, Promise<string>>();
const exeIcon = (path: string) => {
  if (!icons.has(path))
    icons.set(
      path,
      invoke<string>("exe_icon", { path }).catch(() => ""),
    );
  return icons.get(path)!;
};

export function useExeIcon(path: string | null) {
  const [got, setGot] = useState(["", ""]);
  useEffect(() => {
    let alive = true;
    if (path)
      void exeIcon(path).then((b) => {
        if (alive) setGot([path, b]);
      });
    return () => {
      alive = false;
    };
  }, [path]);
  return path && got[0] === path && got[1] ? `data:image/png;base64,${got[1]}` : "";
}

export function DefaultArt({ game }: { game: Game }) {
  const icon = useExeIcon(game.exe);
  const hue = [...game.name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 360;
  const initials = game.name
    .split(/[\s:\-–_.]+/)
    .map((w) => [...w][0] ?? "")
    .filter((c) => /[\p{L}\p{N}]/u.test(c))
    .slice(0, 2)
    .join("")
    .toUpperCase();
  if (game.egg !== undefined) {
    return (
      <span className="ph egg">
        <i className="ph-mono" aria-hidden>
          ?
        </i>
        <b>???</b>
      </span>
    );
  }
  return (
    <span className={`ph${icon ? " exe" : ""}`} style={{ "--h": hue } as CSSProperties}>
      {icon ? (
        <>
          <img className="exeBg" alt="" src={icon} />
          <img className="exeIco" alt="" src={icon} />
        </>
      ) : (
        <i className="ph-mono" aria-hidden>
          {initials}
        </i>
      )}
      <b>{game.name}</b>
    </span>
  );
}
