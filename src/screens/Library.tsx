/**
 * Bibliothèque : filtres en onglets texte + grille de jaquettes, virtualisée (seules les rangées
 * visibles existent dans la page) pour rester fluide avec ~20 000 jeux.
 * Référence : maquettes/v3.html et docs/DA.md (« Bibliothèque »).
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { focusGame } from "../ambience";
import { Cover } from "../components/Cover";
import { Ident } from "../components/Ident";
import { bump, press } from "../feedback";
import { Facts } from "../icons";
import { currentDevice, onAction, type Action } from "../input";
import { launchGame } from "../launch";
import { moveInGrid, moveInRow, visibleRange } from "../nav";
import { FILTERS, libraryList } from "../rails";
import { SFX } from "../sfx";
import { useStore } from "../store";

/** Taille des cartes en pixels, d'après les jetons de theme.css (--gh, espacements en rem). */
function metrics(w: number, h: number) {
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  const cardH = Math.min(600, Math.max(140, innerHeight * 0.25)); // --gh: clamp(140px, 25vh, 600px)
  const cardW = (cardH * 2) / 3, gapX = 1.3 * rem, gapY = 1.8 * rem;
  const cols = Math.max(1, Math.floor((w + gapX) / (cardW + gapX)));
  // Rangées entièrement nettes : hors marge du haut (1,4rem) et fondu du bas (3rem), voir #gridWrap.
  const fullRows = Math.max(1, Math.floor((h - 4.4 * rem + gapY) / (cardH + gapY)));
  return { cardH, cardW, gapX, rowH: cardH + gapY, cols, fullRows, rowsVisible: Math.max(1, Math.ceil(h / (cardH + gapY))) };
}

export function Library() {
  const games = useStore((s) => s.games);
  const visible = useStore((s) => s.screen === "lib");
  const [filter, setFilter] = useState(0);
  const [sel, setSel] = useState(0);
  const [scrollSel, setScrollSel] = useState(0); // sélection qui pilote le défilement (pas la souris)
  const [zone, setZone] = useState<"grid" | "filter">("grid");
  const list = useMemo(() => libraryList(games, filter), [games, filter]);

  // Taille de la zone de la grille (suivie quand la fenêtre change).
  const wrapRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = wrapRef.current!;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const m = metrics(box.w, box.h);
  const { from, to, firstRow } = visibleRange(scrollSel, m.cols, list.length, m.rowsVisible, m.fullRows);
  const offsetX = (box.w - (m.cols * m.cardW + (m.cols - 1) * m.gapX)) / 2;

  const game = list[sel] ?? null;
  // Pas de bande-annonce dans la bibliothèque : seulement l'accent, le fond et l'effet.
  useEffect(() => { if (visible) focusGame(game, "none"); }, [game, visible]);

  const setFilterTo = (i: number) => { setFilter(i); setSel(0); setScrollSel(0); };
  const latest = useRef({ list, sel, zone, filter, cols: m.cols, game });
  latest.current = { list, sel, zone, filter, cols: m.cols, game };

  useEffect(() => onAction((a: Action) => {
    const s = useStore.getState();
    if (s.screen !== "lib" || s.qmOpen) return;
    const { list, sel, zone, filter, cols, game } = latest.current;
    const filtersEl = document.getElementById("filters");
    if (zone === "filter") {
      if (a === "left" || a === "right") {
        const n = moveInRow(filter, FILTERS.length, a === "left" ? -1 : 1);
        if (n === null) return bump(filtersEl, a);
        SFX.move();
        return setFilterTo(n);
      }
      if (a === "down" && list.length) { SFX.rail(); return setZone("grid"); }
      if (a === "up") bump(filtersEl, a);
      return;
    }
    if (a === "up" || a === "down" || a === "left" || a === "right") {
      if (!list.length) { if (a === "up") { SFX.rail(); setZone("filter"); } return; }
      const n = moveInGrid(sel, list.length, cols, a);
      if (n === "out-up") { SFX.rail(); return setZone("filter"); }
      if (n === null) return bump(gridRef.current, a);
      a === "up" || a === "down" ? SFX.rail() : SFX.move();
      setSel(n);
      setScrollSel(n);
    } else if (a === "a" && game) {
      SFX.ok();
      press(gridRef.current?.querySelector(".card.focus"));
      launchGame(game);
    } else if (a === "y" && game) {
      SFX.ok();
      s.openPage(game.id, "lib");
    }
  }), []);

  // Molette : une rangée à la fois.
  const wheelAt = useRef(0);
  const onWheel = (e: React.WheelEvent) => {
    if (performance.now() - wheelAt.current < 130 || !list.length) return;
    wheelAt.current = performance.now();
    const n = moveInGrid(sel, list.length, m.cols, e.deltaY > 0 ? "down" : "up");
    if (typeof n !== "number") return;
    SFX.rail();
    setZone("grid");
    setSel(n);
    setScrollSel(n);
  };

  return (
    <section id="lib" className={`screen${visible ? "" : " off"}`} onWheel={onWheel}>
      <div id="libHead">
        <div id="libTitle">
          <h2>Bibliothèque</h2>
          <span id="libCount">{list.length.toLocaleString("fr-FR")} jeu{list.length > 1 ? "x" : ""}</span>
        </div>
        <div id="filters">
          {FILTERS.map((f, i) => (
            <span key={f.label} className={`flt${i === filter ? " on" : ""}${zone === "filter" && i === filter ? " focus" : ""}`}
              onClick={() => { SFX.move(); setZone("grid"); setFilterTo(i); }}>
              {f.label}
            </span>
          ))}
        </div>
      </div>
      <div id="gridWrap" ref={wrapRef}>
        <div id="grid" ref={gridRef} style={{ display: "block", position: "relative", transform: `translateY(${-firstRow * m.rowH}px)` }}>
          {list.slice(from, to).map((g, k) => {
            const i = from + k;
            return (
              <Cover
                key={g.id}
                game={g}
                focused={zone === "grid" && i === sel}
                style={{ position: "absolute", left: offsetX + (i % m.cols) * (m.cardW + m.gapX), top: Math.floor(i / m.cols) * m.rowH, height: m.cardH, width: m.cardW }}
                onHover={() => { if (currentDevice() === "mouse" && (i !== sel || zone !== "grid")) { SFX.move(); setZone("grid"); setSel(i); } }}
                onClick={() => { SFX.ok(); useStore.getState().openPage(g.id, "lib"); }}
              />
            );
          })}
        </div>
      </div>
      {!list.length && <div id="empty">Aucun jeu dans ce filtre</div>}
      {game && (
        <div id="libInfo">
          <Ident game={game} id="libIdent" />
          <div className="facts" id="libFacts"><Facts game={game} where="lib" /></div>
        </div>
      )}
    </section>
  );
}
