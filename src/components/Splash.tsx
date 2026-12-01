import { useEffect, useRef, useState, type CSSProperties } from "react";
import { gameArt } from "../art";
import { useStore, type SplashKind } from "../store";
import { Avatar } from "./Profile";
import { locale, t } from "../i18n";

export const SPLASHES: { k: SplashKind; label: string }[] = [
  { k: "neon", label: "Néon" },
  { k: "blocs", label: "Blocs" },
  { k: "jaquettes", label: "Jaquettes" },
  { k: "aucun", label: "Aucun" },
];
const DURATION: Record<SplashKind, number> = { neon: 1900, blocs: 1900, jaquettes: 2500, aucun: 0 };

export function Splash() {
  const kind = useStore((s) => s.settings.splash);
  const replay = useStore((s) => s.splashReplay);
  const [phase, setPhase] = useState<"on" | "out" | "off">(kind === "aucun" ? "off" : "on");

  useEffect(() => { if (replay) setPhase(kind === "aucun" ? "off" : "on"); }, [replay]);
  useEffect(() => {
    if (phase === "on") { const t = setTimeout(() => setPhase("out"), DURATION[kind]); return () => clearTimeout(t); }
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
      {kind === "neon" && <Neon />}
      {kind === "blocs" && <Blocs />}
      {kind === "jaquettes" && <Wall />}
    </div>
  );
}

function Neon() {
  const text = useStore((s) => s.settings.splashText).trim() || "Manette Launcher";
  return (
    <div className="spNeon">
      <i className="spMark" />
      <h1>{[...text].map((c, i) => <span key={i} style={{ "--i": i } as CSSProperties}>{c === " " ? " " : c}</span>)}</h1>
      <b className="spSweep" />
    </div>
  );
}

function Blocs() {
  const name = useStore((s) => s.settings.name) || t("Joueur");
  const count = useStore((s) => s.games.length);
  return (
    <div className="spBlocs">
      <h1>{t("Bonjour,")} <em>{name}</em></h1>
      <div className="spBar">{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ "--i": i } as CSSProperties} />)}</div>
      <p>{count ? t("{n} jeux prêts", { n: count.toLocaleString(locale()) }) : t("Chargement de la bibliothèque")}</p>
    </div>
  );
}

function Wall() {
  const games = useStore((s) => s.games);
  const { name, avatar } = useStore((s) => s.settings);
  const [arts, setArts] = useState<string[] | null>(null);
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !games.length) return;
    started.current = true;
    const urls = [...new Set(
      [...games]
        .sort((a, b) => b.playtime - a.playtime || (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0) || Number(b.installed) - Number(a.installed))
        .map((g) => gameArt(g, "library_capsule"))
        .filter((u): u is string => !!u),
    )].slice(0, 36);
    const ok: string[] = [];
    const finish = () => setArts((cur) => cur ?? ok.slice(0, 30));
    void Promise.all(urls.map((u) => { const img = new Image(); img.src = u; return img.decode().then(() => { ok.push(u); }, () => {}); })).then(finish);
    setTimeout(finish, 900);
  }, [games]);
  const rows = [0, 1, 2].map((r) => {
    const row = (arts ?? []).filter((_, i) => i % 3 === r);
    while (row.length && row.length < 16) row.push(...row);
    return row;
  });
  return (
    <div className="spWall">
      <div className={`spRows${arts?.length ? " go" : ""}`}>
        {arts && rows.map((row, r) => (
          <div key={r} className="spRow">
            {row.map((u, i) => <img key={i} alt="" src={u} />)}
          </div>
        ))}
      </div>
      <div className="spWho"><Avatar appid={avatar} name={name || t("Joueur")} className="big" /><b>{name || t("Joueur")}</b></div>
    </div>
  );
}
