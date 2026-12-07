import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Game } from "../types";
import { focusGame } from "../ambience";
import { useKept } from "../kept";
import { Cover } from "../components/Cover";
import { addGame } from "../components/Settings";
import { bump, press } from "../feedback";
import { Facts, ICONS } from "../icons";
import { currentDevice, onAction, type Action } from "../input";
import { launchGame } from "../launch";
import { locale, t } from "../i18n";
import { moveInGrid, moveInRow, visibleRange } from "../nav";
import { FILTERS, libraryList, MOODS, PLATFORMS, SORTS, PADS } from "../rails";
import { SFX } from "../sfx";
import { useStore, overlayOpen } from "../store";

let remCache = 0;
addEventListener("resize", () => { remCache = 0; });
function metrics(w: number, h: number) {
  const rem = remCache ||= parseFloat(getComputedStyle(document.documentElement).fontSize);
  const cardH = Math.min(600, Math.max(140, innerHeight * 0.25));
  const cardW = (cardH * 2) / 3, gapX = 1.3 * rem, gapY = 1.8 * rem, content = w - 1.6 * rem, inner = content - 0.8 * rem;
  const cols = Math.max(1, Math.floor((inner + gapX) / (cardW + gapX)));
  const fullRows = Math.max(1, Math.floor((h - 4.4 * rem + gapY) / (cardH + gapY)));
  return { cardH, cardW, gapX, content, rowH: cardH + gapY, cols, fullRows, rowsVisible: Math.max(1, Math.ceil(h / (cardH + gapY))) };
}

export function Library({ fav = false }: { fav?: boolean }) {
  const me = fav ? "fav" : "lib";
  const all = useStore((s) => s.games);
  const games = useMemo(() => (fav ? all.filter((g) => g.favorite) : all), [all, fav]);
  const visible = useStore((s) => s.screen === me);
  const filtersRef = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useKept(`${me}.filter`, fav ? 2 : 0);
  const [sel, setSel] = useKept(`${me}.sel`, 0);
  const [scrollSel, setScrollSel] = useKept(`${me}.scroll`, 0);
  const [zone, setZone] = useKept<"grid" | "filter" | "sort">(`${me}.zone`, "grid");
  const sort = useStore((s) => s.settings.libSort);
  const platform = useStore((s) => s.settings.libPlatform);
  const mood = useStore((s) => s.settings.libMood);
  const pad = useStore((s) => s.settings.libPad);
  const [sortOpen, setSortOpen] = useState(false);
  const [sortRow, setSortRow] = useState(0);
  const shown = useRef<Game[]>([]);
  const list = useMemo(() => (visible ? (shown.current = libraryList(games, filter, sort, platform, mood, pad)) : shown.current), [visible, games, filter, sort, platform, mood, pad]);
  const [picked, setPicked] = useKept(`${me}.picked`, `${sort}|${platform}|${mood}|${pad}`);
  useEffect(() => {
    const now = `${sort}|${platform}|${mood}|${pad}`;
    if (now === picked) return;
    setPicked(now);
    setSel(0);
    setScrollSel(0);
  }, [sort, platform, mood, pad]);
  useEffect(() => { if (!visible) setSortOpen(false); }, [visible]);
  const view = `${filter}|${sort}|${platform}|${mood}|${pad}`;
  const held = useRef({ view, list, id: null as number | null });
  useLayoutEffect(() => {
    const h = held.current;
    if (h.list !== list && h.view === view && h.id !== null && list[sel]?.id !== h.id) {
      const i = list.findIndex((g) => g.id === h.id);
      if (i >= 0) { held.current = { view, list, id: h.id }; setSel(i); setScrollSel(i); return; }
    }
    held.current = { view, list, id: list[sel]?.id ?? null };
  }, [list, sel, view]);
  const total = list.length + (fav ? 0 : 1);
  useEffect(() => { if (visible && total && sel >= total) { setSel(total - 1); setScrollSel(total - 1); } }, [visible, total, sel, setScrollSel]);

  const wrapRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = wrapRef.current!;
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const m = metrics(box.w, box.h);
  const { from, to, firstRow } = visibleRange(scrollSel, m.cols, total, m.rowsVisible, m.fullRows);
  const offsetX = (m.content - (m.cols * m.cardW + (m.cols - 1) * m.gapX)) / 2;

  const game = list[sel] ?? null;
  useEffect(() => { if (visible) focusGame(game, "none"); }, [game, visible]);
  const onAdd = visible && zone === "grid" && !fav && sel === list.length;
  useEffect(() => { useStore.setState({ libAdd: onAdd }); }, [onAdd]);

  const setFilterTo = (i: number) => { setFilter(i); setSel(0); setScrollSel(0); };
  const latest = useRef({ total, sel, zone, filter, cols: m.cols, game, sortOpen, sortRow });
  latest.current = { total, sel, zone, filter, cols: m.cols, game, sortOpen, sortRow };
  const SORT_ROWS = [{ key: "libSort", title: "Trier par", opts: SORTS }, { key: "libPlatform", title: "Plateforme", opts: PLATFORMS }, { key: "libMood", title: "Envie de", opts: MOODS }, { key: "libPad", title: "Manette", opts: PADS }] as const;
  const RESET = SORT_ROWS.length;
  const reset = () => { SFX.toggle(); useStore.getState().setOpt({ libSort: 0, libPlatform: 0, libMood: 0, libPad: 0 }); useStore.getState().showToast(t("Filtres réinitialisés")); };
  const choose = (row: number, v: number) => { SFX.toggle(); useStore.getState().setOpt({ [SORT_ROWS[row]!.key]: v }); };

  useEffect(() => onAction((a: Action) => {
    const s = useStore.getState();
    if (s.screen !== me || overlayOpen(s)) return;
    const { total, sel, zone, filter, cols, game, sortOpen, sortRow } = latest.current;
    const filtersEl = filtersRef.current;
    if (sortOpen) {
      if (a === "a" && sortRow === RESET) return reset();
      if (a === "b" || a === "a") { SFX.back(); return setSortOpen(false); }
      if (a === "up" || a === "down") {
        const n = moveInRow(sortRow, SORT_ROWS.length + 1, a === "up" ? -1 : 1);
        if (n === null) return SFX.edge();
        SFX.move();
        return setSortRow(n);
      }
      if ((a === "left" || a === "right") && sortRow < RESET) {
        const row = SORT_ROWS[sortRow]!, cur = s.settings[row.key];
        return choose(sortRow, (cur + (a === "left" ? -1 : 1) + row.opts.length) % row.opts.length);
      }
      return;
    }
    if (a === "b") {
      if (zone !== "grid") return SFX.edge();
      SFX.back();
      setSel(0);
      setScrollSel(0);
      return setZone("filter");
    }
    if (zone === "sort") {
      if (a === "left") { SFX.move(); return setZone("filter"); }
      if (a === "a") { SFX.ok(); setSortRow(0); return setSortOpen(true); }
      if (a === "down" && total) { SFX.rail(); return setZone("grid"); }
      if (a === "right" || a === "up") bump(filtersEl, a);
      return;
    }
    if (zone === "filter") {
      if (a === "left" || a === "right") {
        const n = moveInRow(filter, FILTERS.length, a === "left" ? -1 : 1);
        if (n === null && a === "right") { SFX.move(); return setZone("sort"); }
        if (n === null) return bump(filtersEl, a);
        SFX.move();
        return setFilterTo(n);
      }
      if (a === "down" && total) { SFX.rail(); return setZone("grid"); }
      if (a === "up") bump(filtersEl, a);
      return;
    }
    if (a === "up" || a === "down" || a === "left" || a === "right") {
      if (!total) { if (a === "up") { SFX.rail(); setZone("filter"); } return; }
      const n = moveInGrid(sel, total, cols, a);
      if (n === "out-up") { SFX.rail(); return setZone("filter"); }
      if (n === null) return bump(gridRef.current, a);
      a === "up" || a === "down" ? SFX.rail() : SFX.move();
      setSel(n);
      setScrollSel(n);
    } else if (a === "a" && game) {
      SFX.ok();
      press(gridRef.current?.querySelector(".card.focus"));
      launchGame(game);
    } else if (a === "a" && !fav) {
      press(gridRef.current?.querySelector(".addCard.focus"));
      addGame();
    } else if (a === "y" && game) {
      SFX.ok();
      s.openPage(game.id, me);
    }
  }), []);

  const wheelAt = useRef(0);
  const onWheel = (e: React.WheelEvent) => {
    if (performance.now() - wheelAt.current < 130 || !total) return;
    wheelAt.current = performance.now();
    const n = moveInGrid(sel, total, m.cols, e.deltaY > 0 ? "down" : "up");
    if (typeof n !== "number") return;
    SFX.rail();
    setZone("grid");
    setSel(n);
    setScrollSel(n);
  };

  return (
    <section id={me} className={`screen libScreen${visible ? "" : " off"}`} onWheel={onWheel}>
      <div id="libHead">
        <div id="libTitle">
          <h2>{fav ? t("Favoris") : t("Bibliothèque")}</h2>
          <span id="libCount">{list.length.toLocaleString(locale())} {list.length > 1 ? t("jeux") : t("jeu")}</span>
        </div>
        <div id="filters" ref={filtersRef}>
          {FILTERS.map((f, i) => (
            <span key={f.label} className={`flt${i === filter ? " on" : ""}${zone === "filter" && i === filter ? " focus" : ""}`}
              onClick={() => { SFX.move(); setZone("grid"); setFilterTo(i); }}>
              {t(f.label)}
            </span>
          ))}
          <span id="sortBtn" className={`${zone === "sort" ? "focus" : ""}${sortOpen ? " open" : ""}${sort || platform || mood || pad ? " on" : ""}`}
            onClick={() => { SFX.ok(); setZone("sort"); setSortRow(0); setSortOpen(!sortOpen); }}>
            {ICONS.sort}
            {t(SORTS[sort]?.label ?? "")}{platform ? ` · ${t(PLATFORMS[platform]?.label ?? "")}` : ""}{mood ? ` · ${t(MOODS[mood]?.label ?? "")}` : ""}{pad ? ` · ${t(PADS[pad]?.label ?? "")}` : ""}
          </span>
          {sortOpen && (
            <div id="sortPop">
              {SORT_ROWS.map((row, r) => (
                <div key={row.key} className={`sortRow${sortRow === r ? " sel" : ""}`} onMouseEnter={() => setSortRow(r)}>
                  <b>{t(row.title)}</b>
                  <div className="chips">
                    {row.opts.map((o, i) => (
                      <span key={o.label} className={`chip${[sort, platform, mood, pad][r] === i ? " on" : ""}`} onClick={() => choose(r, i)}>{t(o.label)}</span>
                    ))}
                  </div>
                </div>
              ))}
              <div className={`sortRow sortReset${sortRow === RESET ? " sel" : ""}${sort || platform || mood || pad ? "" : " idle"}`} onMouseEnter={() => setSortRow(RESET)} onClick={reset}>
                <b>{t("Réinitialiser les filtres")}</b>
              </div>
            </div>
          )}
        </div>
        <i className={`rowArrow up libUp${zone === "grid" && !sortOpen ? " on" : ""}`}><svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6" /></svg></i>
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
                onClick={() => { SFX.ok(); useStore.getState().openPage(g.id, me); }}
              />
            );
          })}
          {!fav && list.length >= from && list.length < to && (
            <div className={`card addCard${zone === "grid" && sel === list.length ? " focus" : ""}`}
              style={{ position: "absolute", left: offsetX + (list.length % m.cols) * (m.cardW + m.gapX), top: Math.floor(list.length / m.cols) * m.rowH, height: m.cardH, width: m.cardW }}
              onMouseEnter={() => { if (currentDevice() === "mouse" && (sel !== list.length || zone !== "grid")) { SFX.move(); setZone("grid"); setSel(list.length); } }}
              onClick={addGame}>
              <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg>
              <span>{t("Tu ne trouves pas ton jeu ?")}</span>
              <b>{t("Ajoute-le")}</b>
            </div>
          )}
        </div>
      </div>
      <div className="libDownWrap">
        <i className={`rowArrow down libDown${!sortOpen && ((zone === "filter" && total > 0) || (zone === "grid" && Math.floor(sel / m.cols) < Math.floor((total - 1) / m.cols))) ? " on" : ""}`}><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" /></svg></i>
      </div>
      {!list.length && (fav && !games.length ? (
        <div id="empty" className="noFav">
          {ICONS.heart}
          <b>{t("Vous n'avez pas encore de favori")}</b>
          <span>{t("Ouvrez la fiche d'un jeu et touchez le cœur pour l'ajouter ici.")}</span>
        </div>
      ) : <div id="empty">{t("Aucun jeu dans ce filtre")}</div>)}
      {game && (
        <div id="libInfo">
          <div className="facts" id="libFacts"><Facts game={game} where="lib" /></div>
        </div>
      )}
    </section>
  );
}
