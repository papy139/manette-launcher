import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { gameArt } from "../art";
import { useStore, type SplashKind } from "../store";
import { Avatar } from "./Profile";
import { t } from "../i18n";
import type { Game } from "../types";

export const SPLASHES: { k: SplashKind; label: string }[] = [
  { k: "jaquettes", label: "Par défaut" },
  { k: "mosaique", label: "Mosaïque" },
  { k: "retour", label: "Bon retour" },
  { k: "console", label: "Console" },
  { k: "manette", label: "Manette" },
  { k: "aucun", label: "Aucun" },
];
const DURATION: Record<SplashKind, number> = { jaquettes: 2500, mosaique: 2400, retour: 2800, console: 2200, manette: 2500, aucun: 0 };

export function Splash() {
  const kind = useStore((s) => s.settings.splash);
  const replay = useStore((s) => s.splashReplay);
  const [phase, setPhase] = useState<"on" | "out" | "off">(kind === "aucun" ? "off" : "on");

  useEffect(() => {
    if (replay) setPhase(kind === "aucun" ? "off" : "on");
  }, [replay]);
  useEffect(() => {
    if (phase === "on") {
      const t = setTimeout(() => setPhase("out"), DURATION[kind]);
      return () => clearTimeout(t);
    }
    if (phase === "out") {
      const t = setTimeout(() => {
        setPhase("off");
        document.body.classList.add("intro");
        setTimeout(() => document.body.classList.remove("intro"), 1000);
      }, 450);
      return () => clearTimeout(t);
    }
  }, [phase, kind, replay]);

  if (phase === "off") return null;
  return (
    <div id="splash" key={replay} className={`sp-${kind}${phase === "out" ? " out" : ""}`}>
      {kind === "jaquettes" && <Wall />}
      {kind === "mosaique" && <Mosaic />}
      {kind === "retour" && <Back />}
      {kind === "console" && <Console />}
      {kind === "manette" && <Pad />}
    </div>
  );
}

function useArts(pick: (games: Game[]) => Game[], kind: "library_capsule" | "library_hero", max: number) {
  const games = useStore((s) => s.games);
  const [arts, setArts] = useState<string[] | null>(null);
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !games.length) return;
    started.current = true;
    const urls = [
      ...new Set(
        pick(games)
          .map((g) => gameArt(g, kind))
          .filter((u): u is string => !!u),
      ),
    ].slice(0, max + 6);
    const ok: string[] = [];
    const finish = () => setArts((cur) => cur ?? urls.filter((u) => ok.includes(u)).slice(0, max));
    void Promise.all(
      urls.map((u) => {
        const img = new Image();
        img.src = u;
        return img.decode().then(
          () => {
            ok.push(u);
          },
          () => {},
        );
      }),
    ).then(finish);
    setTimeout(finish, 900);
  }, [games]);
  return arts;
}

const mostPlayed = (games: Game[]) =>
  [...games].sort((a, b) => b.playtime - a.playtime || (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0) || Number(b.installed) - Number(a.installed));

function Who({ text }: { text?: string }) {
  const { name, avatar } = useStore((s) => s.settings);
  return (
    <div className="spWho">
      <Avatar appid={avatar} name={name || t("Joueur")} className="big" />
      <b>{text ?? (name || t("Joueur"))}</b>
    </div>
  );
}

function Wall() {
  const arts = useArts(mostPlayed, "library_capsule", 30);
  const rows = [0, 1, 2].map((r) => {
    const row = (arts ?? []).filter((_, i) => i % 3 === r);
    while (row.length && row.length < 16) row.push(...row);
    return row;
  });
  return (
    <div className="spWall">
      <div className={`spRows${arts?.length ? " go" : ""}`}>
        {arts &&
          rows.map((row, r) => (
            <div key={r} className="spRow">
              {row.map((u, i) => (
                <img key={i} alt="" src={u} />
              ))}
            </div>
          ))}
      </div>
      <Who />
    </div>
  );
}

function Mosaic() {
  const arts = useArts(mostPlayed, "library_capsule", 24);
  const cells = arts?.length ? Array.from({ length: 24 }, (_, i) => arts[i % arts.length]!) : [];
  return (
    <div className="spMosaic">
      <div className="spGrid">
        {cells.map((u, i) => (
          <img
            key={i}
            alt=""
            src={u}
            style={{ "--i": (i % 8) + Math.floor(i / 8) * 3, "--x": i % 8 < 4 ? -1 : 1, "--r": `${((i * 37) % 21) - 10}deg` } as CSSProperties}
          />
        ))}
      </div>
      <Who />
    </div>
  );
}

function Back() {
  const name = useStore((s) => s.settings.name) || t("Joueur");
  const games = useStore((s) => s.games);
  const last = useMemo(
    () =>
      games
        .filter((g) => g.lastPlayed)
        .sort((a, b) => b.lastPlayed! - a.lastPlayed!)
        .find((g) => gameArt(g, "library_hero")),
    [games],
  );
  const arts = useArts(() => (last ? [last] : []), "library_hero", 1);
  const hours = last ? Math.round(last.playtime / 3600) : 0;
  return (
    <div className="spBack">
      {arts?.[0] && <img alt="" src={arts[0]} />}
      <div className="spBackTxt">
        <b>{t("Bon retour, {name}", { name })}</b>
        {last && arts?.[0] && (
          <span>
            {last.name}
            {hours ? ` · ${t("{n} h de jeu", { n: hours })}` : ""}
          </span>
        )}
      </div>
    </div>
  );
}

function Console() {
  return (
    <div className="spConsole">
      <i className="spLight" />
      <Who />
    </div>
  );
}

function Pad() {
  const BTN: [number, number, string][] = [
    [16.5, 13.4, "#3ddc84"],
    [18.2, 11.7, "#ff4d4d"],
    [14.8, 11.7, "#4da3ff"],
    [16.5, 10, "#ffc83d"],
  ];
  return (
    <div className="spPad">
      <svg viewBox="0 0 24 24">
        <path pathLength={1} d="M7 7h10a4.5 4.5 0 0 1 4.4 3.6l.9 4.6a2.6 2.6 0 0 1-4.6 2.1L16 15H8l-1.7 2.3a2.6 2.6 0 0 1-4.6-2.1l.9-4.6A4.5 4.5 0 0 1 7 7Z" />
        <path pathLength={1} d="M7.5 10v3.4M5.8 11.7h3.4" />
        {BTN.map(([x, y, c], i) => (
          <circle key={i} cx={x} cy={y} r={0.7} style={{ "--c": c, "--i": i } as CSSProperties} />
        ))}
      </svg>
    </div>
  );
}
