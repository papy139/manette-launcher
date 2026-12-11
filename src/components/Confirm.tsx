import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { artUrl } from "../art";
import { currentDevice, onAction } from "../input";
import { lineMove, moveInRow } from "../nav";
import { SFX } from "../sfx";
import { useStore } from "../store";
import { loopOn } from "../loop";
import { Glyph } from "./Glyph";
import { LABELS, LOGOS, ownExe, storePages } from "./Stores";
import { openStorePage } from "../launch";
import { track } from "../telemetry";
import { t } from "../i18n";
import { shortPath } from "../rails";

interface Platform {
  store: string;
  installed: boolean;
  canLaunch: boolean;
  canInstall: boolean;
}
interface Choice {
  store: string | null;
  label: string;
}

export function Confirm() {
  const game = useStore((s) => s.confirm);
  const pick = useStore((s) => s.pickStore);
  const [platforms, setPlatforms] = useState<Platform[] | null>(null);
  const [sel, setSel] = useState(0);
  const ready = useRef(false);

  useEffect(() => {
    ready.current = false;
    setPlatforms(null);
    setSel(0);
    if (!game) return;
    document.body.classList.add("confirm");
    let alive = true;
    if (pick) setPlatforms(storePages(game.stores).map((store) => ({ store, installed: false, canLaunch: false, canInstall: false })));
    else
      invoke<Platform[]>("game_platforms", { gameId: game.id }).then(
        (p) => {
          if (alive) setPlatforms(p);
        },
        () => {
          if (alive) {
            const s = useStore.getState();
            s.setConfirm(null);
            s.showToast(t("Impossible de lancer ce jeu"));
          }
        },
      );
    const tm = setTimeout(() => {
      ready.current = true;
    }, 0);
    return () => {
      alive = false;
      clearTimeout(tm);
      document.body.classList.remove("confirm");
    };
  }, [game, pick]);

  const installed = platforms?.filter((p) => p.installed && p.canLaunch) ?? [];
  const install = !pick && !installed.length;
  const targets = pick ? (platforms ?? []) : install ? (platforms ?? []).filter((p) => p.canInstall) : installed;
  const fromStore = !!platforms?.some((p) => p.store === "Microsoft Store");
  const shown = (s: string) => (s === "Xbox" && fromStore ? "Microsoft Store" : s);
  const name = (s: string) => t(LABELS[shown(s)] ?? shown(s));
  const choices: Choice[] = [
    ...targets.map((p) => ({ store: p.store, label: targets.length > 1 || install || pick ? name(p.store) : t("Lancer") })),
    { store: null, label: t(targets.length ? "Annuler" : "Fermer") },
  ];
  const latest = useRef({ choices, sel, install, pick, platforms, run: (_: Choice) => {} });

  const run = (c: Choice) => {
    const s = useStore.getState();
    const g = s.confirm;
    if (!g) return;
    s.setConfirm(null);
    if (!c.store) return SFX.back();
    const { install, pick } = latest.current;
    if (pick) return openStorePage(g, c.store);
    SFX.launch();
    invoke("game_action", { gameId: g.id, store: c.store, install }).then(
      () => {
        if (!install) {
          track("launch");
          useStore.setState((st) => ({ launchedAt: { ...st.launchedAt, [g.id]: Date.now() }, running: [...st.running, g.id] }));
        }
        s.showToast(
          install
            ? t("{store} s'ouvre pour installer {game}, ça peut prendre quelques secondes", { store: name(c.store!), game: g.name })
            : t("Lancement de {game}", { game: g.name }),
        );
      },
      () => {
        track("action", "launch_fail");
        s.showToast(t(install ? "Impossible de lancer l'installation" : "Impossible de lancer ce jeu"));
      },
    );
  };
  latest.current = { choices, sel, install, pick, platforms, run };

  useEffect(
    () =>
      onAction((a) => {
        if (!useStore.getState().confirm || !ready.current) return;
        const { choices, sel, platforms } = latest.current;
        if (a === "a" && platforms === null) return;
        if (a === "left" || a === "right" || a === "up" || a === "down") {
          const n =
            a === "up" || a === "down" ? lineMove(".cfBtns > .btn", sel, a === "up" ? -1 : 1) : moveInRow(sel, choices.length, a === "left" ? -1 : 1, loopOn());
          if (n === null) return SFX.edge();
          SFX.move();
          setSel(n);
        } else if (a === "a") {
          latest.current.run(choices[sel]!);
        }
      }),
    [],
  );

  if (!game) return null;
  return (
    <div
      id="confirmLayerConfirm"
      className="confirmLayer"
      onClick={(e) => {
        if (e.target === e.currentTarget) run({ store: null, label: "" });
      }}
    >
      <div className="cfBox cut">
        {game.steamAppId && <img className="cfArt" alt="" src={artUrl(game.steamAppId, "library_capsule")} />}
        <div className="cfMain">
          <div className="label">
            {platforms === null ? "…" : pick ? t("Page du magasin") : t(install ? (targets.length ? "Installer le jeu" : "Pas installé") : "Lancer le jeu")}
          </div>
          <h2>{game.name}</h2>
          <p>
            {platforms === null ? (
              ""
            ) : pick ? (
              t("Ce jeu est sur plusieurs magasins : choisissez lequel ouvrir.")
            ) : install ? (
              targets.length > 1 ? (
                t("Ce jeu est disponible sur plusieurs plateformes : choisissez où l'installer.")
              ) : targets.length ? (
                t("Le jeu n'est pas installé. {store} va s'ouvrir pour l'installer.", { store: name(targets[0]!.store) })
              ) : (
                t("Ce jeu ne peut pas être installé depuis l'app : ouvrez son launcher.")
              )
            ) : installed.length > 1 ? (
              t("Ce jeu est installé sur plusieurs plateformes : choisissez laquelle utiliser.")
            ) : ownExe(installed[0]!.store) && game.exe ? (
              <>
                {t("Le jeu va se lancer depuis :")}
                <span className="cfPath">{shortPath(game.exe)}</span>
              </>
            ) : (
              t("Le jeu va se lancer avec {store}.", { store: name(installed[0]!.store) })
            )}
          </p>
          <div className="cfBtns">
            {platforms &&
              choices.map((c, i) => (
                <span
                  key={c.store ?? "none"}
                  className={`btn cut${i === sel ? " sel" : ""}${c.store ? "" : " ghost"}`}
                  onMouseEnter={() => {
                    if (currentDevice() === "mouse" && i !== sel) {
                      SFX.move();
                      setSel(i);
                    }
                  }}
                  onClick={() => run(c)}
                >
                  <span className="gl">
                    <Glyph a="a" />
                  </span>
                  {c.store && LOGOS[shown(c.store)] && (
                    <svg className="cfLogo" viewBox="0 0 24 24">
                      <path d={LOGOS[shown(c.store)]} />
                    </svg>
                  )}
                  {c.label}
                </span>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
}
