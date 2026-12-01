import { useEffect, useMemo, useRef, useState } from "react";
import { focusGame } from "../ambience";
import { Capsule } from "../components/Capsule";
import { Glyph } from "../components/Glyph";
import { Ident } from "../components/Ident";
import { Roulette } from "../components/Roulette";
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

export function Home() {
  const games = useStore((s) => s.games);
  const visible = useStore((s) => s.screen === "home");
  const rows = useMemo(() => buildRows(games, daySeed(new Date())), [games]);

  const [hr, setHr] = useState(0);
  const [hc, setHc] = useState([0, 0, 0]);
  const [scroll, setScroll] = useState([0, 0, 0]);
  const [dice, setDice] = useState<Game | null>(null);
  const [rolling, setRolling] = useState(false);
  const [wheel, setWheel] = useState<{ strip: Game[]; win: number } | null>(null);
  const rollingRef = useRef(false);
  const stripRefs = useRef<(HTMLDivElement | null)[]>([]);
  const rowsRef = useRef<HTMLDivElement>(null);

  const row = rows[hr];
  const item = row?.items[hc[hr] ?? 0];
  const game = item ? (item.dice ? dice : item.game) : null;

  const pick = () => { const all = useStore.getState().games; return all[Math.floor(Math.random() * all.length)] ?? null; };
  const roll = () => {
    if (rollingRef.current || !useStore.getState().games.length) return;
    rollingRef.current = true;
    setRolling(true);
    const win = 40 + Math.floor(Math.random() * 6);
    const strip = Array.from({ length: win + 6 }, pick) as Game[];
    setWheel({ strip, win });
  };
  const landed = () => {
    if (!wheel) return;
    setDice(wheel.strip[wheel.win]!);
    setWheel(null);
    rollingRef.current = false;
    setRolling(false);
    const card = document.querySelector(".cap.dice");
    card?.classList.add("jackpot");
    setTimeout(() => card?.classList.remove("jackpot"), 600);
  };

  useEffect(() => { if (visible) focusGame(game, rolling ? "none" : "home"); }, [game, visible, rolling]);
  useEffect(() => { if (visible && item?.dice && !dice) setDice(pick()); }, [item, visible]);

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

  const latest = useRef({ rows, hr, hc, item, game });
  latest.current = { rows, hr, hc, item, game };
  useEffect(() => onAction((a: Action) => {
    const s = useStore.getState();
    if (s.screen !== "home" || s.qmOpen || s.confirm || s.search || rollingRef.current) return;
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
  }), []);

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
      {wheel && <Roulette strip={wheel.strip} win={wheel.win} total={games.length} onDone={landed} />}
    </section>
  );
}
