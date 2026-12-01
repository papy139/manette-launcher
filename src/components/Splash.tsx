/**
 * Écran de chargement au lancement, au choix dans les paramètres (Néon, Blocs, Jaquettes, Aucun).
 * Animé en CSS, il dure ~2 s puis s'efface et lance l'entrée de l'accueil (classe `intro`).
 * Changer le choix dans les paramètres le rejoue en aperçu (`splashReplay`).
 */
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { artUrl } from "../art";
import { useStore, type SplashKind } from "../store";
import { Avatar } from "./Profile";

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

  // (re)démarrage : au lancement, puis à chaque aperçu demandé depuis les paramètres
  useEffect(() => { if (replay) setPhase(kind === "aucun" ? "off" : "on"); }, [replay]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (phase === "on") { const t = setTimeout(() => setPhase("out"), DURATION[kind]); return () => clearTimeout(t); }
    if (phase === "out") {
      const t = setTimeout(() => {
        setPhase("off");
        document.body.classList.add("intro"); // l'accueil entre en glissant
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

/** Les lettres s'allument une à une en grésillant, puis un trait de lumière passe dessous. */
function Neon() {
  return (
    <div className="spNeon">
      <i className="spMark" />
      <h1>{[..."Manette Launcher"].map((c, i) => <span key={i} style={{ "--i": i } as CSSProperties}>{c === " " ? " " : c}</span>)}</h1>
      <b className="spSweep" />
    </div>
  );
}

/** « Bonjour, pseudo » et une barre de blocs qui se remplit, comme un démarrage de console. */
function Blocs() {
  const name = useStore((s) => s.settings.name) || "Joueur";
  const count = useStore((s) => s.games.length);
  return (
    <div className="spBlocs">
      <h1>Bonjour, <em>{name}</em></h1>
      <div className="spBar">{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ "--i": i } as CSSProperties} />)}</div>
      <p>{count ? `${count.toLocaleString("fr-FR")} jeux prêts` : "Chargement de la bibliothèque"}</p>
    </div>
  );
}

/** Mur incliné des jeux les plus joués qui défile, avatar et pseudo au centre. */
function Wall() {
  const games = useStore((s) => s.games);
  const { name, avatar } = useStore((s) => s.settings);
  const ids = useMemo(
    () => games.filter((g) => g.steamAppId && g.playtime > 0).sort((a, b) => b.playtime - a.playtime).slice(0, 30).map((g) => g.steamAppId!),
    [games],
  );
  const rows = [0, 1, 2].map((r) => ids.filter((_, i) => i % 3 === r));
  return (
    <div className="spWall">
      <div className="spRows">
        {rows.map((row, r) => (
          <div key={r} className="spRow" style={{ "--r": r } as CSSProperties}>
            {[...row, ...row].map((id, i) => <img key={i} alt="" src={artUrl(id, "library_capsule")} />)}
          </div>
        ))}
      </div>
      <div className="spWho"><Avatar appid={avatar} name={name || "Joueur"} className="big" /><b>{name || "Joueur"}</b></div>
    </div>
  );
}
