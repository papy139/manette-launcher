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
import { countBy, FILTERS, KINDS, LENGTHS, libraryList, PADS, PLAY_MODES, SORTS, storeCounts } from "../rails";
import { LABELS } from "../components/Stores";
import { SFX } from "../sfx";
import { useStore, overlayOpen } from "../store";
import { loopOn } from "../loop";

let remCache = 0;
addEventListener("resize", () => {
  remCache = 0;
});
function metrics(w: number, h: number) {
  const rem = (remCache ||= parseFloat(getComputedStyle(document.documentElement).fontSize));
  const cardH = Math.min(600, Math.max(140, innerHeight * 0.25));
  const cardW = (cardH * 2) / 3,
    gapX = 1.3 * rem,
    gapY = 1.8 * rem,
    content = w - 1.6 * rem,
    inner = content - 0.8 * rem;
  const cols = Math.max(1, Math.floor((inner + gapX) / (cardW + gapX)));
  const fullRows = Math.max(1, Math.floor((h - 4.4 * rem + gapY) / (cardH + gapY)));
  return { cardH, cardW, gapX, content, rowH: cardH + gapY, cols, fullRows, rowsVisible: Math.max(1, Math.ceil(h / (cardH + gapY))) };
}

type Counts = { stores: ReturnType<typeof storeCounts>; kinds: ReturnType<typeof countBy>; modes: ReturnType<typeof countBy> };
const countsCache = new WeakMap<Game[], Counts>();
const countsOf = (games: Game[]): Counts => {
  let c = countsCache.get(games);
  if (!c) {
    c = { stores: storeCounts(games), kinds: countBy(games, KINDS), modes: countBy(games, PLAY_MODES) };
    countsCache.set(games, c);
  }
  return c;
};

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
  const desc = useStore((s) => s.settings.libDesc);
  const stores = useStore((s) => s.settings.libStores);
  const kinds = useStore((s) => s.settings.libKinds);
  const modes = useStore((s) => s.settings.libModes);
  const length = useStore((s) => s.settings.libLength);
  const pad = useStore((s) => s.settings.libPad);
  const [sortOpen, setSortOpen] = useState(false);
  const [sortRow, setSortRow] = useState(0);
  const [chip, setChip] = useState(0);
  const shown = useRef<Game[]>([]);
  const list = useMemo(
    () => (visible ? (shown.current = libraryList(games, filter, { sort, desc, stores, kinds, modes, length, pad })) : shown.current),
    [visible, games, filter, sort, desc, stores, kinds, modes, length, pad],
  );
  const counts = useMemo(() => (sortOpen ? countsOf(games) : null), [sortOpen, games]);
  // Préchauffage en tâche de fond : la première ouverture du menu est déjà instantanée.
  useEffect(() => {
    if (!games.length) return;
    const warm = () => void countsOf(games);
    const idle = window.requestIdleCallback;
    const id = idle ? idle(warm, { timeout: 4000 }) : window.setTimeout(warm, 1500);
    return () => (window.cancelIdleCallback ? window.cancelIdleCallback(id) : clearTimeout(id));
  }, [games]);
  const choice = `${sort}|${desc}|${stores.join(",")}|${kinds.join(",")}|${modes.join(",")}|${length}|${pad}`;
  const [picked, setPicked] = useKept(`${me}.picked`, choice);
  useEffect(() => {
    if (choice === picked) return;
    setPicked(choice);
    setSel(0);
    setScrollSel(0);
  }, [choice]);
  useEffect(() => {
    if (!visible) setSortOpen(false);
  }, [visible]);
  useEffect(() => {
    if (sortOpen) document.querySelector("#sortPop .sortRow.sel")?.scrollIntoView({ block: "nearest" });
  }, [sortOpen, sortRow]);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState<[boolean, boolean]>([false, false]);
  const arrows = () => {
    const el = bodyRef.current;
    if (!el) return;
    const up = el.scrollTop > 2,
      down = el.scrollTop + el.clientHeight < el.scrollHeight - 2;
    setEdges((p) => (p[0] === up && p[1] === down ? p : [up, down]));
  };
  useLayoutEffect(() => {
    if (sortOpen) arrows();
  });
  const view = `${filter}|${choice}`;
  const held = useRef({ view, list, id: null as number | null });
  useLayoutEffect(() => {
    const h = held.current;
    if (h.list !== list && h.view === view && h.id !== null && list[sel]?.id !== h.id) {
      const i = list.findIndex((g) => g.id === h.id);
      if (i >= 0) {
        held.current = { view, list, id: h.id };
        setSel(i);
        setScrollSel(i);
        return;
      }
    }
    held.current = { view, list, id: list[sel]?.id ?? null };
  }, [list, sel, view]);
  const total = list.length + (fav ? 0 : 1);
  useEffect(() => {
    if (visible && total && sel >= total) {
      setSel(total - 1);
      setScrollSel(total - 1);
    }
  }, [visible, total, sel, setScrollSel]);

  const wrapRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    // Le composant ne rend rien quand il est masqué (voir plus bas) : rien à mesurer.
    if (!visible) return;
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [visible]);
  const m = metrics(box.w, box.h);
  const { from, to, firstRow } = visibleRange(scrollSel, m.cols, total, m.rowsVisible, m.fullRows);
  const offsetX = (m.content - (m.cols * m.cardW + (m.cols - 1) * m.gapX)) / 2;

  const game = list[sel] ?? null;
  useEffect(() => {
    if (visible) focusGame(game, "none");
  }, [game, visible]);
  const onAdd = visible && zone === "grid" && !fav && sel === list.length;
  useEffect(() => {
    useStore.setState({ libAdd: onAdd });
  }, [onAdd]);

  const setFilterTo = (i: number) => {
    setFilter(i);
    setSel(0);
    setScrollSel(0);
  };
  const setOpt = useStore.getState().setOpt;
  const single = (title: string, labels: string[], cur: number, pick: (i: number) => void) => ({
    title,
    multi: false,
    chips: labels.map((label, i) => ({ label: t(label), on: i === cur })),
    pick,
  });
  const multi = (title: string, key: "libStores" | "libKinds" | "libModes", on: string[], found: [string, number][], name: (s: string) => string) => ({
    title,
    multi: true,
    chips: [{ label: t("Tous"), on: !on.length }, ...found.map(([s, n]) => ({ label: `${name(s)} · ${n.toLocaleString(locale())}`, on: on.includes(s) }))],
    pick: (i: number) => {
      const s = found[i - 1]?.[0];
      setOpt({ [key]: !s ? [] : on.includes(s) ? on.filter((x) => x !== s) : [...on, s] });
    },
  });
  const SORT_ROWS = [
    single(
      "Trier par",
      SORTS.map((s) => s.label),
      sort,
      (i) => setOpt({ libSort: i, libDesc: SORTS[i]!.desc }),
    ),
    single("Ordre", ["Croissant", "Décroissant"], Number(desc), (i) => setOpt({ libDesc: i === 1 })),
    multi("Magasin", "libStores", stores, counts?.stores ?? [], (s) => t(LABELS[s] ?? s)),
    multi("Genre", "libKinds", kinds, counts?.kinds ?? [], t),
    multi("Mode de jeu", "libModes", modes, counts?.modes ?? [], t),
    single(
      "Durée",
      LENGTHS.map((o) => o.label),
      length,
      (i) => setOpt({ libLength: i }),
    ),
    single(
      "Manette",
      PADS.map((o) => o.label),
      pad,
      (i) => setOpt({ libPad: i }),
    ),
  ];
  const RESET = SORT_ROWS.length;
  const active = stores.length + kinds.length + modes.length + Number(length > 0) + Number(pad > 0);
  const reset = () => {
    SFX.toggle();
    setOpt({ libSort: 0, libDesc: false, libStores: [], libKinds: [], libModes: [], libLength: 0, libPad: 0 });
    useStore.getState().showToast(t("Filtres réinitialisés"));
  };
  const latest = useRef({ total, sel, zone, filter, cols: m.cols, game, sortOpen, sortRow, chip, rows: SORT_ROWS });
  latest.current = { total, sel, zone, filter, cols: m.cols, game, sortOpen, sortRow, chip, rows: SORT_ROWS };
  const choose = (row: number, v: number) => {
    SFX.toggle();
    latest.current.rows[row]!.pick(v);
  };

  useEffect(
    () =>
      onAction((a: Action) => {
        const s = useStore.getState();
        if (s.screen !== me || overlayOpen(s)) return;
        const { total, sel, zone, filter, cols, game, sortOpen, sortRow, chip, rows } = latest.current;
        const filtersEl = filtersRef.current;
        if (sortOpen) {
          const row = rows[sortRow];
          if (a === "a" && sortRow === RESET) return reset();
          if (a === "a" && row?.multi) return choose(sortRow, chip);
          if (a === "b" || a === "a") {
            SFX.back();
            return setSortOpen(false);
          }
          if (a === "up" || a === "down") {
            const n = moveInRow(sortRow, rows.length + 1, a === "up" ? -1 : 1, loopOn());
            if (n === null) return SFX.edge();
            SFX.move();
            setChip(0);
            return setSortRow(n);
          }
          if ((a === "left" || a === "right") && row) {
            const step = a === "left" ? -1 : 1;
            if (row.multi) {
              const n = moveInRow(chip, row.chips.length, step, loopOn());
              if (n === null) return SFX.edge();
              SFX.move();
              return setChip(n);
            }
            const cur = Math.max(
              0,
              row.chips.findIndex((c) => c.on),
            );
            return choose(sortRow, (cur + step + row.chips.length) % row.chips.length);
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
          if (a === "left") {
            SFX.move();
            return setZone("filter");
          }
          if (a === "a") {
            SFX.ok();
            setSortRow(0);
            return setSortOpen(true);
          }
          if (a === "down" && total) {
            SFX.rail();
            return setZone("grid");
          }
          if (a === "right" || a === "up") bump(filtersEl, a);
          return;
        }
        if (zone === "filter") {
          if (a === "left" || a === "right") {
            const n = moveInRow(filter, FILTERS.length, a === "left" ? -1 : 1);
            if (n === null && a === "right") {
              SFX.move();
              return setZone("sort");
            }
            if (n === null) return bump(filtersEl, a);
            SFX.move();
            return setFilterTo(n);
          }
          if (a === "down" && total) {
            SFX.rail();
            return setZone("grid");
          }
          if (a === "up") {
            SFX.rail();
            return useStore.getState().setTabsFocus(true);
          }
          return;
        }
        if (a === "up" || a === "down" || a === "left" || a === "right") {
          if (!total) {
            if (a === "up") {
              SFX.rail();
              setZone("filter");
            }
            return;
          }
          const n = moveInGrid(sel, total, cols, a);
          if (n === "out-up") {
            SFX.rail();
            return setZone("filter");
          }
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
      }),
    [],
  );

  const wheelAt = useRef(0);
  const onWheel = (e: React.WheelEvent) => {
    if (performance.now() - wheelAt.current < 130 || !total || sortOpen) return;
    wheelAt.current = performance.now();
    const n = moveInGrid(sel, total, m.cols, e.deltaY > 0 ? "down" : "up");
    if (typeof n !== "number") return;
    SFX.rail();
    setZone("grid");
    setSel(n);
    setScrollSel(n);
  };

  // Une seule instance rendue à la fois (Bibliothèque / Favoris partagent les mêmes IDs DOM).
  // Les deux composants restent montés : leur état (filtre, sélection, défilement) est conservé.
  if (!visible) return null;

  return (
    <section id={me} className={`screen libScreen${visible ? "" : " off"}`} onWheel={onWheel}>
      <div id="libHead">
        <div id="libTitle">
          <h2>{fav ? t("Favoris") : t("Bibliothèque")}</h2>
          <span id="libCount">
            {list.length.toLocaleString(locale())} {list.length > 1 ? t("jeux") : t("jeu")}
          </span>
        </div>
        <div id="filters" ref={filtersRef}>
          {FILTERS.map((f, i) => (
            <span
              key={f.label}
              className={`flt${i === filter ? " on" : ""}${zone === "filter" && i === filter ? " focus" : ""}`}
              onClick={() => {
                SFX.move();
                setZone("grid");
                setFilterTo(i);
              }}
            >
              {t(f.label)}
            </span>
          ))}
          <span
            id="sortBtn"
            className={`${zone === "sort" ? "focus" : ""}${sortOpen ? " open" : ""}${sort || desc || active ? " on" : ""}`}
            onClick={() => {
              SFX.ok();
              setZone("sort");
              setSortRow(0);
              setChip(0);
              setSortOpen(!sortOpen);
            }}
          >
            {ICONS.sort}
            {t(SORTS[sort]?.label ?? "")} {desc ? "↓" : "↑"}
            {active ? ` · ${t(active > 1 ? "{n} filtres" : "{n} filtre", { n: active })}` : ""}
          </span>
        </div>
        <i className={`rowArrow up libUp${zone === "grid" && !sortOpen ? " on" : ""}`}>
          <svg viewBox="0 0 24 24">
            <path d="M6 15l6-6 6 6" />
          </svg>
        </i>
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
                style={{
                  position: "absolute",
                  left: offsetX + (i % m.cols) * (m.cardW + m.gapX),
                  top: Math.floor(i / m.cols) * m.rowH,
                  height: m.cardH,
                  width: m.cardW,
                }}
                onHover={() => {
                  if (currentDevice() === "mouse" && (i !== sel || zone !== "grid")) {
                    SFX.move();
                    setZone("grid");
                    setSel(i);
                  }
                }}
                onClick={() => {
                  SFX.ok();
                  useStore.getState().openPage(g.id, me);
                }}
              />
            );
          })}
          {!fav && list.length >= from && list.length < to && (
            <div
              className={`card addCard${zone === "grid" && sel === list.length ? " focus" : ""}`}
              style={{
                position: "absolute",
                left: offsetX + (list.length % m.cols) * (m.cardW + m.gapX),
                top: Math.floor(list.length / m.cols) * m.rowH,
                height: m.cardH,
                width: m.cardW,
              }}
              onMouseEnter={() => {
                if (currentDevice() === "mouse" && (sel !== list.length || zone !== "grid")) {
                  SFX.move();
                  setZone("grid");
                  setSel(list.length);
                }
              }}
              onClick={addGame}
            >
              <svg viewBox="0 0 24 24">
                <path d="M12 5v14M5 12h14" />
              </svg>
              <span>{t("Tu ne trouves pas ton jeu ?")}</span>
              <b>{t("Ajoute-le")}</b>
            </div>
          )}
        </div>
      </div>
      <div className="libDownWrap">
        <i
          className={`rowArrow down libDown${!sortOpen && ((zone === "filter" && total > 0) || (zone === "grid" && Math.floor(sel / m.cols) < Math.floor((total - 1) / m.cols))) ? " on" : ""}`}
        >
          <svg viewBox="0 0 24 24">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </i>
      </div>
      {!list.length &&
        (fav && !games.length ? (
          <div id="empty" className="noFav">
            {ICONS.heart}
            <b>{t("Vous n'avez pas encore de favori")}</b>
            <span>{t("Ouvrez la fiche d'un jeu et touchez le cœur pour l'ajouter ici.")}</span>
          </div>
        ) : (
          <div id="empty">{t("Aucun jeu dans ce filtre")}</div>
        ))}
      {game && (
        <div id="libInfo">
          <div className="facts" id="libFacts">
            <Facts game={game} where="lib" />
          </div>
        </div>
      )}
      {sortOpen && (
        <div
          id="sortVeil"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              SFX.back();
              setSortOpen(false);
            }
          }}
        >
          <div id="sortPop">
            <h3>
              {t("Trier et filtrer")}
              <span>
                {list.length.toLocaleString(locale())} {list.length > 1 ? t("jeux") : t("jeu")}
              </span>
            </h3>
            <div className="sortScroll">
              <i className={`rowArrow up${edges[0] ? " on" : ""}`}>
                <svg viewBox="0 0 24 24">
                  <path d="M6 15l6-6 6 6" />
                </svg>
              </i>
              <div id="sortBody" ref={bodyRef} onScroll={arrows}>
                {SORT_ROWS.map((row, r) => (
                  <div key={row.title} className={`sortRow${sortRow === r ? " sel" : ""}`} onMouseEnter={() => setSortRow(r)}>
                    <b>{t(row.title)}</b>
                    <div className="chips">
                      {row.chips.map((c, i) => (
                        <span
                          key={i}
                          className={`chip${c.on ? " on" : ""}${row.multi && sortRow === r && chip === i ? " cur" : ""}`}
                          onClick={() => {
                            setSortRow(r);
                            setChip(i);
                            choose(r, i);
                          }}
                        >
                          {c.label}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              <i className={`rowArrow down${edges[1] ? " on" : ""}`}>
                <svg viewBox="0 0 24 24">
                  <path d="M6 9l6 6 6-6" />
                </svg>
              </i>
            </div>
            <div
              className={`sortRow sortReset${sortRow === RESET ? " sel" : ""}${sort || desc || active ? "" : " idle"}`}
              onMouseEnter={() => setSortRow(RESET)}
              onClick={reset}
            >
              <b>{t("Réinitialiser les filtres")}</b>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
