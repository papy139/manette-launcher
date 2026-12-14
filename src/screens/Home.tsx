import { invoke } from "@tauri-apps/api/core";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { focusGame } from "../ambience";
import { Capsule } from "../components/Capsule";
import { Glyph } from "../components/Glyph";
import { Ident } from "../components/Ident";
import { LABELS } from "../components/Stores";
import { bump, press } from "../feedback";
import { Facts } from "../icons";
import { currentDevice, onAction, type Action } from "../input";
import { launchGame } from "../launch";
import { moveInRow } from "../nav";
import { locale, shortDate, t } from "../i18n";
import { buildRows, daySeed, normName, type Item, REVIEW } from "../rails";
import { dedupeFree, freeCore, freeLive } from "../free";
import { useKept } from "../kept";
import { SFX } from "../sfx";
import { useStore, overlayOpen } from "../store";
import { loopOn } from "../loop";
import type { FreeGame, Game } from "../types";

export const day = (iso: string) => new Date(iso).toLocaleDateString(locale(), { day: "numeric", month: "short" });
const hour = (iso: string) => new Date(iso).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });
const asGame = (f: FreeGame, i: number): Game => ({
  id: -1 - i,
  name: f.title,
  norm: normName(f.title),
  tags: "",
  pad: null,
  genre: null,
  modes: null,
  duration: null,
  pitch: null,
  stores: f.store,
  installed: false,
  playtime: 0,
  steamAppId: f.store === "Steam" ? f.slug : null,
  epicAppName: null,
  lastPlayed: null,
  favorite: false,
  epicTall: f.tall,
  epicWide: f.wide,
  epicDesc: f.desc || null,
  steamTags: "",
  controller: null,
  hidden: false,
  recent: null,
  size: null,
  needsUpdate: false,
  revPct: null,
  revCount: null,
  revScore: null,
  descriptors: "",
  updateSize: null,
  steamModes: "",
  storeGenre: null,
  exe: null,
  customArt: null,
  note: null,
  pick: null,
  free: f,
});
export const claim = (g: Game) => {
  const f = g.free!,
    toast = useStore.getState().showToast;
  if (!f.slug || !freeLive(f)) {
    SFX.edge();
    return toast(t("Disponible à partir du {d} à {h}", { d: day(f.from), h: hour(f.from) }));
  }
  SFX.ok();
  invoke<boolean>("open_free", { store: f.store, id: f.slug }).then(
    (wait) => {
      toast(t(wait ? "Epic Games s'ouvre, patiente un instant…" : "Récupère-le sur la page du magasin"));
    },
    () => toast(t("Impossible d'ouvrir la page du magasin")),
  );
};
const freeKey = (f: FreeGame) => `${f.store}:${freeCore(f.title) || f.title}`;
/** Tableau vide stable : sans offre gratuite, l'accueil ne doit pas être recalculé toutes les 30 s. */
const NO_FREE_ITEMS: Item[] = [];
export const hideFree = (g: Game) => {
  const s = useStore.getState();
  SFX.back();
  s.setOpt({ freeHidden: [...s.settings.freeHidden, freeKey(g.free!)].slice(-60) });
  s.showToast(t("{name} masqué des jeux gratuits", { name: g.name }));
};
export const claimLabel = (f: FreeGame) => (freeLive(f) && !f.owned && (f.dlc ? f.baseOwned : true) ? "Récupérer" : "Voir la page");
export const freeLine = (f: FreeGame): string => {
  const store = LABELS[f.store] ?? f.store;
  if (f.owned) return t("Déjà obtenu sur {store} · il est à toi", { store });
  if (!freeLive(f)) return t("Gratuit sur {store} à partir du {d} à {h}", { store, d: day(f.from), h: hour(f.from) });
  if (f.dlc && !f.baseOwned)
    return f.base ? t("Il faut posséder {base} pour le récupérer", { base: f.base }) : t("Il faut posséder le jeu de base pour le récupérer");
  if (f.dlc) return t("DLC offert par {store}", { store });
  return t("Offert par {store} · à toi pour toujours une fois récupéré", { store });
};

export function Home() {
  const games = useStore((s) => s.games);
  const visible = useStore((s) => s.screen === "home");
  const showRecent = useStore((s) => s.settings.showRecent);
  const showEpicFree = useStore((s) => s.settings.showEpicFree);
  const freeHidden = useStore((s) => s.settings.freeHidden);
  const [free, setFree] = useKept<FreeGame[]>("home.free", []);
  const [today, setToday] = useState(() => new Date().toDateString());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setToday(new Date().toDateString()), 600_000);
    return () => clearInterval(id);
  }, []);
  // L'heure ne sert qu'aux offres gratuites : sans offre, inutile de re-rendre l'accueil.
  useEffect(() => {
    if (!showEpicFree || !free.length) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, [showEpicFree, free.length]);
  useEffect(() => {
    if (showEpicFree) invoke<FreeGame[]>("free_games").then(setFree, () => {});
  }, [showEpicFree, today]);
  // Rafraîchit la possession réelle (le jeu disparaît quand il est bien dans la bibliothèque).
  useEffect(() => {
    if (!showEpicFree || !visible) return;
    const id = window.setInterval(() => invoke<FreeGame[]>("free_games").then(setFree, () => {}), 600_000);
    return () => clearInterval(id);
  }, [showEpicFree, visible]);
  const [roll, setRoll] = useState(0);
  // Les jeux gratuits dépendent de l'heure (date de fin) ; les rangées non : on sépare les deux
  // pour ne pas reconstruire tout l'accueil toutes les 30 secondes.
  const freeItems = useMemo<Item[]>(() => {
    if (!showEpicFree || !free.length) return NO_FREE_ITEMS;
    const owned = new Set<string>();
    for (const g of games) {
      owned.add(g.norm);
      if (g.steamAppId) owned.add(g.steamAppId);
    }
    const hidden = new Set(freeHidden);
    return dedupeFree(
      free.filter((f) => !hidden.has(freeKey(f))),
      now,
    )
      .map((f) => {
        const live = freeLive(f, now);
        const has = f.owned || (!f.dlc && (owned.has(normName(f.title)) || (f.store === "Steam" && owned.has(f.slug))));
        const lacks = f.dlc && !f.baseOwned && (f.store === "Epic" || !!f.baseId) && !owned.has(f.baseId ?? "") && !(f.base && owned.has(normName(f.base)));
        const why = has
          ? t("Obtenu")
          : !live
            ? t("Dès le {d} à {h}", { d: day(f.from), h: hour(f.from) })
            : lacks
              ? t("Jeu requis")
              : f.dlc
                ? t("DLC")
                : f.store === "Steam"
                  ? t("Temps limité")
                  : t("Jusqu'au {d} à {h}", { d: day(f.until), h: hour(f.until) });
        // Choix assumé (cf. commit « offres possédées ou inaccessibles masquées ») : les offres
        // déjà obtenues ou dont le jeu de base manque ne sont pas affichées dans le rail.
        return { f, why, tag: has || !live || lacks ? ("dim" as const) : undefined, keep: !has && !lacks };
      })
      .filter((x) => x.keep)
      .map(({ f, why, tag }, i) => ({ game: asGame({ ...f, owned: false }, i), why, tag }));
  }, [games, showEpicFree, free, freeHidden, now]);

  // Rangées « éditoriales » : indépendantes de l'heure ; `today` ne les rafraîchit qu'une fois
  // par jour (le seed « Pour ce soir » change à minuit).
  const baseRows = useMemo(
    () =>
      buildRows(games, daySeed(new Date()), Date.now() / 1000, roll)
        .filter((r) => showRecent || r.id !== "recent")
        .map((r) => (r.more ? { ...r, items: [...r.items, { game: null, why: "" }] } : r)),
    [games, showRecent, roll, today],
  );
  const rows = useMemo(() => {
    if (!freeItems.length) return baseRows;
    const base = [...baseRows];
    const at = base.findIndex((r) => r.id === "tonight");
    base.splice(at < 0 ? base.length : at, 0, {
      id: "free",
      title: "Jeux gratuits",
      sub: "Offerts pour un temps limité sur Epic Games et Steam",
      items: freeItems,
    });
    return base;
  }, [baseRows, freeItems]);

  const [hr, setHr] = useKept("home.hr", 0);
  const [hc, setHc] = useKept("home.hc", [0, 0, 0]);
  const [scroll, setScroll] = useKept("home.scroll", [0, 0, 0]);
  const stripRefs = useRef<(HTMLDivElement | null)[]>([]);
  const rowIds = useRef<string[]>([]);
  useLayoutEffect(() => {
    const old = rowIds.current,
      now = rows.map((r) => r.id);
    rowIds.current = now;
    const clamp = (a: number[]) => {
      const n = a.map((c, i) => Math.max(0, Math.min(c, (rows[i]?.items.length ?? 1) - 1)));
      return n.every((v, i) => v === a[i]) ? a : n;
    };
    if (!old.length || old.join("|") === now.join("|")) {
      setHc(clamp);
      return;
    }
    const remap = (a: number[]) =>
      now.map((id) => {
        const i = old.indexOf(id);
        return i < 0 ? 0 : (a[i] ?? 0);
      });
    setHc((a) => clamp(remap(a)));
    setScroll(remap);
    setHr((h) => {
      const i = h ? now.indexOf(old[h] ?? "") : 0;
      return i >= 0 ? i : Math.max(0, Math.min(h, now.length - 1));
    });
  }, [rows]);
  const rowsRef = useRef<HTMLDivElement>(null);

  const [offset, setOffset] = useState(0);
  useLayoutEffect(() => {
    const all = rowsRef.current?.querySelectorAll<HTMLElement>(".row");
    setOffset(all?.[hr] && all[0] ? all[hr].offsetTop - all[0].offsetTop : 0);
  }, [hr, rows]);

  const row = rows[hr];
  const item = row?.items[Math.min(hc[hr] ?? 0, row.items.length - 1)];
  const game = item?.game ?? null;
  const isOn = useStore((s) => !!game && s.running.includes(game.id));

  useEffect(() => {
    if (visible) focusGame(game, "home");
  }, [game, visible]);

  const select = (ri: number, ci: number, withScroll: boolean) => {
    setHr(ri);
    const at = (arr: number[]) => {
      const n = [...arr];
      n[ri] = ci;
      return n;
    };
    setHc(at);
    if (withScroll) setScroll(at);
  };
  const openPage = (g: Game | null) => {
    if (g?.free) {
      SFX.ok();
      return useStore.getState().openFree(g);
    }
    if (g) {
      SFX.ok();
      useStore.getState().openPage(g.id, "home");
    }
  };

  const reroll = (ri: number) => {
    SFX.ok();
    setRoll((n) => n + 1);
    select(ri, 0, true);
  };

  const latest = useRef({ rows, hr, hc, item, game });
  latest.current = { rows, hr, hc, item, game };
  useEffect(
    () =>
      onAction((a: Action) => {
        const s = useStore.getState();
        if (s.screen !== "home" || overlayOpen(s)) return;
        const { rows, hr, hc, game, item } = latest.current;
        const count = rows[hr]?.items.length ?? 0;
        if (a === "b") {
          if (hr === 0 && !hc[0]) return SFX.edge();
          SFX.back();
          return select(0, 0, true);
        }
        if (a === "left" || a === "right") {
          const n = moveInRow(hc[hr] ?? 0, count, a === "left" ? -1 : 1, loopOn());
          if (n === null) return bump(stripRefs.current[hr], a);
          SFX.move();
          select(hr, n, true);
        } else if (a === "up" || a === "down") {
          const n = moveInRow(hr, rows.length, a === "up" ? -1 : 1);
          if (n === null && a === "up") {
            SFX.rail();
            return useStore.getState().setTabsFocus(true);
          }
          if (n === null) return bump(rowsRef.current, a);
          SFX.rail();
          setHr(n);
        } else if (a === "a" && item && !item.game) {
          press(document.getElementById("play"));
          reroll(hr);
        } else if (a === "a") {
          press(document.getElementById("play"));
          if (game?.free) claim(game);
          else if (game) {
            SFX.ok();
            launchGame(game);
          }
        } else if (a === "y") {
          press(document.getElementById("second"));
          openPage(game);
        }
      }),
    [],
  );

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

  const kicker =
    !item || !game
      ? ""
      : row?.id === "resume"
        ? game.lastPlayed
          ? t("Reprendre · dernière partie le {d}", { d: shortDate(game.lastPlayed) })
          : t("Reprendre")
        : game.free
          ? t("Gratuit sur {store} · {why}", { store: LABELS[game.free.store] ?? game.free.store, why: item.why })
          : item.why || (row ? t(row.title) : "");

  return (
    <section id="home" className={`screen${visible ? "" : " off"}`} onWheel={onWheel}>
      {!rows.length ? (
        <div id="spot">
          <div className="label">{t("Aucun jeu pour l'instant")}</div>
        </div>
      ) : item && !game ? (
        <div id="spot" className="swap" key="reroll">
          <div className="label" id="kicker">
            {t("Pépites")}
          </div>
          <h1 className="rerollTitle">{t("Envie d'autres pépites ?")}</h1>
          <div className="facts" id="meta">
            <span className="fact">{t("12 autres jeux très bien notés que tu n'as jamais lancés")}</span>
          </div>
          <div id="actions">
            <span className="btn primary cut" id="play" onClick={() => reroll(hr)}>
              <Glyph a="a" />
              {t("Relancer")}
            </span>
          </div>
        </div>
      ) : (
        <div id="spot" className="swap" key={game?.id ?? "vide"}>
          <div className="label" id="kicker">
            {kicker}
          </div>
          {game && <Ident game={game} id="ident" />}
          <div className="facts" id="meta">
            {game?.free ? <span className="fact hl">{freeLine(game.free)}</span> : game && <Facts game={game} where="home" />}
          </div>
          <div id="actions">
            <span className="btn primary cut" id="play" onClick={() => game && (game.free ? claim(game) : launchGame(game))}>
              <Glyph a="a" />
              {game?.free ? t(claimLabel(game.free)) : game && !game.installed ? t("Installer") : isOn ? t("En cours") : t("Jouer")}
            </span>
            {game && (
              <span className="btn cut" id="second" onClick={() => openPage(game)}>
                <Glyph a="y" />
                {t("Fiche")}
              </span>
            )}
            {game && !game.free && game.revScore && game.revPct !== null && REVIEW[game.revScore] && (
              <div className={`stat rev homeRev r${game.revScore}`}>
                <b>{game.revPct} %</b>
                <span>{t(REVIEW[game.revScore]!)}</span>
              </div>
            )}
          </div>
        </div>
      )}
      <div id="rows">
        <i className={`rowArrow up${hr > 0 ? " on" : ""}`}>
          <svg viewBox="0 0 24 24">
            <path d="M6 15l6-6 6 6" />
          </svg>
        </i>
        <i className={`rowArrow down${hr < rows.length - 1 ? " on" : ""}`}>
          <svg viewBox="0 0 24 24">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </i>
        <div id="rowsIn" ref={rowsRef} style={{ transform: `translateY(${-offset}px)` }}>
          {rows.map((r, ri) => (
            <div key={r.id} className={`row${ri === hr ? " on" : ri < hr ? " past" : ""}`}>
              <h2>
                {t(r.title)}
                <small>{t(r.sub)}</small>
              </h2>
              <div className="strip-wrap">
                <div
                  className="strip"
                  ref={(el) => {
                    stripRefs.current[ri] = el;
                  }}
                  style={{ transform: `translateX(calc(${-Math.max(0, (scroll[ri] ?? 0) - 1)} * (var(--rh) * 460 / 215 + 1.1rem)))` }}
                >
                  {r.items.map((it, ci) =>
                    !it.game ? (
                      <div
                        key="reroll"
                        className={`card cap addCard reroll${ri === hr && ci === (hc[ri] ?? 0) ? " focus" : ""}`}
                        onMouseEnter={() => {
                          if (currentDevice() === "mouse" && (ri !== hr || ci !== hc[ri])) {
                            SFX.move();
                            select(ri, ci, false);
                          }
                        }}
                        onClick={() => reroll(ri)}
                      >
                        <svg viewBox="0 0 24 24">
                          <path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v4h-4" />
                        </svg>
                        <b>{t("Relancer")}</b>
                      </div>
                    ) : (
                      <Capsule
                        key={it.game!.id}
                        item={it}
                        index={ci}
                        focused={ri === hr && ci === (hc[ri] ?? 0)}
                        onHover={() => {
                          if (currentDevice() === "mouse" && (ri !== hr || ci !== hc[ri])) {
                            SFX.move();
                            select(ri, ci, false);
                          }
                        }}
                        onClick={() => openPage(it.game)}
                      />
                    ),
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
