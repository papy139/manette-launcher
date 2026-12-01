import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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

export function Home() {
  const games = useStore((s) => s.games);
  const visible = useStore((s) => s.screen === "home");
  const showRecent = useStore((s) => s.settings.showRecent);
  const showGems = useStore((s) => s.settings.showGems);
  const rows = useMemo(
    () => buildRows(games, daySeed(new Date())).filter((r) => (showRecent || r.title !== "Ajoutés récemment") && (showGems || r.title !== "Pépites")),
    [games, showRecent, showGems],
  );

  const [hr, setHr] = useState(0);
  const [hc, setHc] = useState([0, 0, 0]);
  const [scroll, setScroll] = useState([0, 0, 0]);
  const stripRefs = useRef<(HTMLDivElement | null)[]>([]);
  const rowsRef = useRef<HTMLDivElement>(null);

  const [offset, setOffset] = useState(0);
  useLayoutEffect(() => {
    const all = rowsRef.current?.querySelectorAll<HTMLElement>(".row");
    setOffset(all?.[hr] && all[0] ? all[hr].offsetTop - all[0].offsetTop : 0);
  }, [hr, rows]);

  const row = rows[hr];
  const item = row?.items[hc[hr] ?? 0];
  const game = item?.game ?? null;

  useEffect(() => { if (visible) focusGame(game, "home"); }, [game, visible]);

  const select = (ri: number, ci: number, withScroll: boolean) => {
    setHr(ri);
    setHc((h) => h.map((c, k) => (k === ri ? ci : c)));
    if (withScroll) setScroll((s) => s.map((c, k) => (k === ri ? ci : c)));
  };
  const openPage = (g: Game | null) => { if (g) { SFX.ok(); useStore.getState().openPage(g.id, "home"); } };

  const latest = useRef({ rows, hr, hc, item, game });
  latest.current = { rows, hr, hc, item, game };
  useEffect(() => onAction((a: Action) => {
    const s = useStore.getState();
    if (s.screen !== "home" || s.qmOpen || s.confirm || s.search || s.wheel) return;
    const { rows, hr, hc, game } = latest.current;
    const count = rows[hr]?.items.length ?? 0;
    if (a === "b") {
      if (hr === 0 && !hc[0]) return SFX.edge();
      SFX.back();
      return select(0, 0, true);
    }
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
      if (game) { SFX.ok(); launchGame(game); }
    } else if (a === "y") {
      press(document.getElementById("second"));
      openPage(game);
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

  const kicker = !item || !game ? ""
    : row?.title === "Reprendre" ? (game.lastPlayed ? `Reprendre · dernière partie le ${shortDate(game.lastPlayed)}` : "Reprendre")
    : item.why || (row?.title ?? "");

  return (
    <section id="home" className={`screen${visible ? "" : " off"}`} onWheel={onWheel}>
      {!rows.length ? (
        <div id="spot"><div className="label">Aucun jeu pour l'instant</div></div>
      ) : (
        <div id="spot" className="swap" key={game?.id ?? "vide"}>
          <div className="label" id="kicker">{kicker}</div>
          {game && <Ident game={game} id="ident" />}
          <div className="facts" id="meta">{game && <Facts game={game} where="home" />}</div>
          <div id="actions">
            <span className="btn primary cut" id="play" onClick={() => game && launchGame(game)}><Glyph a="a" />Jouer</span>
            <span className="btn cut" id="second" onClick={() => openPage(game)}><Glyph a="y" />Fiche</span>
          </div>
        </div>
      )}
      <div id="rows">
        <i className={`rowArrow up${hr > 0 ? " on" : ""}`}><svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6" /></svg></i>
        <i className={`rowArrow down${hr < rows.length - 1 ? " on" : ""}`}><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" /></svg></i>
        <div id="rowsIn" ref={rowsRef} style={{ transform: `translateY(${-offset}px)` }}>
        {rows.map((r, ri) => (
          <div key={r.title} className={`row${ri === hr ? " on" : ri < hr ? " past" : ""}`}>
            <h2>{r.title}<small>{r.sub}</small></h2>
            <div className="strip-wrap">
              <div
                className="strip"
                ref={(el) => { stripRefs.current[ri] = el; }}
                style={{ transform: `translateX(calc(${-Math.max(0, (scroll[ri] ?? 0) - 1)} * (var(--rh) * 460 / 215 + 1.1rem)))` }}
              >
                {r.items.map((it, ci) => (
                  <Capsule
                    key={it.game!.id}
                    item={it}
                    index={ci}
                    focused={ri === hr && ci === (hc[ri] ?? 0)}
                    onHover={() => { if (currentDevice() === "mouse" && (ri !== hr || ci !== hc[ri])) { SFX.move(); select(ri, ci, false); } }}
                    onClick={() => openPage(it.game)}
                  />
                ))}
              </div>
            </div>
          </div>
        ))}
        </div>
      </div>
    </section>
  );
}
