/**
 * Accueil : un jeu en vedette + deux rangées (Reprendre, Pour ce soir) qui se termine par le dé.
 * Référence : maquettes/v3.html et docs/DA.md (« Mise en page », « Accueil »).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { focusGame } from "../ambience";
import { Capsule } from "../components/Capsule";
import { Glyph } from "../components/Glyph";
import { Ident } from "../components/Ident";
import { bump, press } from "../feedback";
import { Facts } from "../icons";
import { currentDevice, onAction, type Action } from "../input";
import { launchGame } from "../launch";
import { moveInRow } from "../nav";
import { buildRows, daySeed } from "../rails";
import { SFX } from "../sfx";
import { useStore } from "../store";
import type { Game } from "../types";

const shortDate = (s: number) => new Date(s * 1000).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
const shuffle = <T,>(a: T[]): T[] => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; } return a; };

export function Home() {
  const games = useStore((s) => s.games);
  const visible = useStore((s) => s.screen === "home");
  const rows = useMemo(() => buildRows(games, daySeed(new Date())), [games]);

  const [hr, setHr] = useState(0); // rangée sélectionnée
  const [hc, setHc] = useState([0, 0, 0]); // vignette sélectionnée dans chaque rangée (3 au plus)
  const [scroll, setScroll] = useState([0, 0, 0]); // colonne qui pilote le défilement (la souris ne fait pas défiler)
  const [dice, setDice] = useState<Game | null>(null);
  const [rolling, setRolling] = useState(false);
  const rollingRef = useRef(false);
  const stripRefs = useRef<(HTMLDivElement | null)[]>([]);
  const rowsRef = useRef<HTMLDivElement>(null);

  const row = rows[hr];
  const item = row?.items[hc[hr] ?? 0];
  const game = item ? (item.dice ? dice : item.game) : null;

  // Le dé : fait défiler des jeux dans la vedette, de plus en plus lentement, puis s'arrête.
  const roll = () => {
    const pool = shuffle(games.filter((g) => (g.pad ?? 0) >= 2));
    if (rollingRef.current || !pool.length) return;
    rollingRef.current = true;
    setRolling(true);
    const steps = 14 + Math.floor(Math.random() * 6);
    let i = 0;
    const step = () => {
      setDice(pool[i % pool.length]!);
      SFX.tick();
      if (++i < steps) { setTimeout(step, 45 + 300 * (i / steps) ** 3); return; }
      rollingRef.current = false;
      setRolling(false);
      SFX.win();
      const card = document.querySelector(".cap.dice");
      card?.classList.add("jackpot");
      setTimeout(() => card?.classList.remove("jackpot"), 600);
    };
    step();
  };

  // Le jeu sélectionné colore l'écran (pas de bande-annonce pendant que le dé tourne).
  useEffect(() => { if (visible) focusGame(game, rolling ? "none" : "home"); }, [game, visible, rolling]);
  // Arriver sur le dé pour la première fois le lance.
  useEffect(() => { if (visible && item?.dice && !dice) roll(); }, [item, visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const select = (ri: number, ci: number, withScroll: boolean) => {
    setHr(ri);
    setHc((h) => h.map((c, k) => (k === ri ? ci : c)));
    if (withScroll) setScroll((s) => s.map((c, k) => (k === ri ? ci : c)));
  };
  const openOrRoll = (it = item, g = game) => {
    if (!it) return;
    if (it.dice) return roll();
    if (g) { SFX.ok(); useStore.getState().openPage(g.id, "home"); }
  };

  // Commandes (manette, clavier). On lit l'état le plus récent via une référence.
  const latest = useRef({ rows, hr, hc, item, game });
  latest.current = { rows, hr, hc, item, game };
  useEffect(() => onAction((a: Action) => {
    const s = useStore.getState();
    if (s.screen !== "home" || s.qmOpen || rollingRef.current) return;
    const { rows, hr, hc, item, game } = latest.current;
    const count = rows[hr]?.items.length ?? 0;
    if (a === "left" || a === "right") {
      const n = moveInRow(hc[hr] ?? 0, count, a === "left" ? -1 : 1);
      if (n === null) return bump(stripRefs.current[hr], a);
      SFX.move();
      select(hr, n, true);
    } else if (a === "up" || a === "down") {
      const n = moveInRow(hr, rows.length, a === "up" ? -1 : 1);
      if (n === null) return bump(rowsRef.current, a);
      SFX.rail();
      setHr(n);
    } else if (a === "a") {
      press(document.getElementById("play"));
      if (item?.dice && !game) return roll();
      if (game) { SFX.ok(); launchGame(game); }
    } else if (a === "y") {
      press(document.getElementById("second"));
      openOrRoll(item, game);
    }
  }), []); // eslint-disable-line react-hooks/exhaustive-deps

  // Molette : fait défiler la rangée sélectionnée.
  const wheelAt = useRef(0);
  const onWheel = (e: React.WheelEvent) => {
    if (performance.now() - wheelAt.current < 130) return;
    wheelAt.current = performance.now();
    const count = rows[hr]?.items.length ?? 0;
    const n = moveInRow(hc[hr] ?? 0, count, e.deltaY > 0 ? 1 : -1);
    if (n === null) return bump(stripRefs.current[hr], e.deltaY > 0 ? "right" : "left");
    SFX.move();
    select(hr, n, true);
  };

  const kicker = !item || !game ? "" : item.dice ? (rolling ? "Le dé tourne…" : "Au hasard · le dé a choisi")
    : row?.title === "Reprendre" ? (game.lastPlayed ? `Reprendre · dernière partie le ${shortDate(game.lastPlayed)}` : "Reprendre")
    : item.why || (row?.title ?? "");

  return (
    <section id="home" className={`screen${visible ? "" : " off"}`} onWheel={onWheel}>
      {!rows.length ? (
        <div id="spot"><div className="label">Aucun jeu pour l'instant</div></div>
      ) : (
        <div id="spot" className={rolling ? "" : "swap"} key={rolling ? "rolling" : game?.id ?? "vide"}>
          <div className="label" id="kicker">{kicker}</div>
          {game && <Ident game={game} id="ident" />}
          <div className="facts" id="meta">{game && <Facts game={game} where="home" />}</div>
          <div id="actions">
            <span className="btn primary cut" id="play" onClick={() => game && launchGame(game)}><Glyph a="a" />Jouer</span>
            <span className="btn cut" id="second" onClick={() => openOrRoll()}><Glyph a="y" />{item?.dice ? "Relancer" : "Fiche"}</span>
          </div>
        </div>
      )}
      <div id="rows" ref={rowsRef}>
        {rows.map((r, ri) => (
          <div key={r.title} className={`row${ri === hr ? " on" : ""}`}>
            <h2>{r.title}<small>{r.sub}</small></h2>
            <div className="strip-wrap">
              <div
                className="strip"
                ref={(el) => { stripRefs.current[ri] = el; }}
                // Défilement en CSS pur : (colonne - 1) × (largeur d'une vignette + espace).
                style={{ transform: `translateX(calc(${-Math.max(0, (scroll[ri] ?? 0) - 1)} * (var(--rh) * 460 / 215 + 1.1rem)))` }}
              >
                {r.items.map((it, ci) => (
                  <Capsule
                    key={it.game?.id ?? "dice"}
                    item={it}
                    game={it.dice ? dice : it.game}
                    index={ci}
                    focused={ri === hr && ci === (hc[ri] ?? 0)}
                    rolling={rolling}
                    onHover={() => { if (currentDevice() === "mouse" && !rollingRef.current && (ri !== hr || ci !== hc[ri])) { SFX.move(); select(ri, ci, false); } }}
                    onClick={() => { if (!rollingRef.current) openOrRoll(it, it.dice ? dice : it.game); }}
                  />
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
