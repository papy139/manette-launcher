import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { artUrl } from "../art";
import { currentDevice, onAction } from "../input";
import { moveInRow } from "../nav";
import { SFX } from "../sfx";
import { useStore } from "../store";
import { Glyph } from "./Glyph";
import { LABELS, LOGOS } from "./Stores";
import { t } from "../i18n";
import { shortPath } from "../rails";

interface Platform { store: string; installed: boolean; canLaunch: boolean; canInstall: boolean }
interface Choice { store: string | null; label: string }

export function Confirm() {
  const game = useStore((s) => s.confirm);
  const [platforms, setPlatforms] = useState<Platform[] | null>(null);
  const [sel, setSel] = useState(0);
  const ready = useRef(false);

  useEffect(() => {
    ready.current = false;
    setPlatforms(null);
    setSel(0);
    if (!game) return;
    document.body.classList.add("confirm");
    invoke<Platform[]>("game_platforms", { gameId: game.id }).then(setPlatforms, () => setPlatforms([]));
    const t = setTimeout(() => { ready.current = true; }, 0);
    return () => { clearTimeout(t); document.body.classList.remove("confirm"); };
  }, [game]);

  const installed = platforms?.filter((p) => p.installed && p.canLaunch) ?? [];
  const install = !installed.length;
  const targets = install ? (platforms ?? []).filter((p) => p.canInstall) : installed;
  const name = (s: string) => t(LABELS[s] ?? s);
  const choices: Choice[] = [
    ...targets.map((p) => ({ store: p.store, label: targets.length > 1 || install ? name(p.store) : t("Lancer") })),
    { store: null, label: t(targets.length ? "Annuler" : "Fermer") },
  ];
  const latest = useRef({ choices, sel, install });
  latest.current = { choices, sel, install };

  const run = (c: Choice) => {
    const s = useStore.getState();
    const g = s.confirm;
    if (!g) return;
    s.setConfirm(null);
    if (!c.store) return SFX.back();
    SFX.ok();
    const { install } = latest.current;
    invoke("game_action", { gameId: g.id, store: c.store, install }).then(
      () => { SFX.launch(); s.showToast(install ? t("{store} s'ouvre pour installer {game}, ça peut prendre quelques secondes", { store: name(c.store!), game: g.name }) : t("Lancement de {game}", { game: g.name })); },
      () => s.showToast(t(install ? "Impossible de lancer l'installation" : "Impossible de lancer ce jeu")),
    );
  };

  useEffect(() => onAction((a) => {
    if (!useStore.getState().confirm || !ready.current) return;
    const { choices, sel } = latest.current;
    if (a === "left" || a === "right" || a === "up" || a === "down") {
      const n = moveInRow(sel, choices.length, a === "left" || a === "up" ? -1 : 1);
      if (n === null) return SFX.edge();
      SFX.move();
      setSel(n);
    } else if (a === "a") {
      run(choices[sel]!);
    }
  }), []);

  if (!game) return null;
  return (
    <div id="confirm" onClick={(e) => { if (e.target === e.currentTarget) run({ store: null, label: "" }); }}>
      <div className="cfBox cut">
        {game.steamAppId && <img className="cfArt" alt="" src={artUrl(game.steamAppId, "library_capsule")} />}
        <div className="cfMain">
          <div className="label">{platforms === null ? "…" : t(install ? (targets.length ? "Installer le jeu" : "Pas installé") : "Lancer le jeu")}</div>
          <h2>{game.name}</h2>
          <p>
            {platforms === null ? "" : install
              ? targets.length > 1 ? t("Ce jeu est disponible sur plusieurs plateformes : choisissez où l'installer.")
                : targets.length ? t("Le jeu n'est pas installé. {store} va s'ouvrir pour l'installer.", { store: name(targets[0]!.store) })
                : t("Ce jeu ne peut pas être installé depuis l'app : ouvrez son launcher.")
              : installed.length > 1 ? t("Ce jeu est installé sur plusieurs plateformes : choisissez laquelle utiliser.") : (installed[0]!.store === "Manuel" || installed[0]!.store === "Dossier") && game.exe ? <>{t("Le jeu va se lancer depuis :")}<span className="cfPath">{shortPath(game.exe)}</span></> : t("Le jeu va se lancer avec {store}.", { store: name(installed[0]!.store) })}
          </p>
          <div className="cfBtns">
            {platforms && choices.map((c, i) => (
              <span key={c.store ?? "none"} className={`btn cut${i === sel ? " sel" : ""}${c.store ? "" : " ghost"}`}
                onMouseEnter={() => { if (currentDevice() === "mouse" && i !== sel) { SFX.move(); setSel(i); } }}
                onClick={() => run(c)}>
                <span className="gl"><Glyph a="a" /></span>
                {c.store && LOGOS[c.store] && <svg className="cfLogo" viewBox="0 0 24 24"><path d={LOGOS[c.store]} /></svg>}
                {c.label}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
