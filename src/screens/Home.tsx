import { REVIEW } from "./Page";
import { invoke } from "@tauri-apps/api/core";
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
import { locale, t } from "../i18n";
import { buildRows, daySeed } from "../rails";
import { SFX } from "../sfx";
import { useStore } from "../store";
import type { FreeGame, Game } from "../types";

const flat = (s: string) => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
const day = (iso: string) => new Date(iso).toLocaleDateString(locale(), { day: "numeric", month: "short" });
const asGame = (f: FreeGame, i: number): Game => ({
  id: -1 - i, name: f.title, norm: flat(f.title), tags: "", pad: null, genre: null, modes: null, duration: null, pitch: null,
  stores: f.store, installed: false, playtime: 0, steamAppId: f.store === "Steam" ? f.slug : null, epicAppName: null, lastPlayed: null, favorite: false,
  epicTall: f.tall, epicWide: f.wide, epicDesc: null, steamTags: "", controller: null, hidden: false, recent: null, size: null,
  needsUpdate: false, revPct: null, revCount: null, revScore: null, descriptors: "", updateSize: null, steamModes: "", storeGenre: null, exe: null, customArt: null, note: null, pick: null, free: f,
});
const claim = (g: Game) => {
  SFX.ok();
  invoke("open_free", { store: g.free!.store, id: g.free!.slug }).catch(() => useStore.getState().showToast(t("Impossible d'ouvrir la page du magasin")));
};

const shortDate = (s: number) => new Date(s * 1000).toLocaleDateString(locale(), { day: "numeric", month: "short" });

export function Home() {
  const games = useStore((s) => s.games);
  const visible = useStore((s) => s.screen === "home");
  const showRecent = useStore((s) => s.settings.showRecent);
  const showEpicFree = useStore((s) => s.settings.showEpicFree);
  const [free, setFree] = useState<FreeGame[]>([]);
  useEffect(() => { if (showEpicFree) invoke<FreeGame[]>("free_games").then(setFree, () => {}); }, [showEpicFree]);
  const [roll, setRoll] = useState(0);
  const rows = useMemo(() => {
    const base = buildRows(games, daySeed(new Date()), Date.now() / 1000, roll)
      .filter((r) => (showRecent || r.title !== "Ajoutés récemment"))
      .map((r) => (r.more ? { ...r, items: [...r.items, { game: null, why: "" }] } : r));
    const owned = new Set(games.flatMap((g) => [g.norm, g.steamAppId ?? ""]));
    const items = free
      .filter((f) => !owned.has(flat(f.title)) && !(f.store === "Steam" && owned.has(f.slug)))
      .map((f, i) => ({ game: asGame(f, i), why: f.store === "Steam" ? t("Temps limité") : f.now ? t("Jusqu'au {d}", { d: day(f.until) }) : t("Dès le {d}", { d: day(f.from) }) }));
    if (!showEpicFree || !items.length) return base;
    const at = base.findIndex((r) => r.title === "Pour ce soir");
    base.splice(at < 0 ? base.length : at + 1, 0, { title: "Jeux gratuits", sub: "Offerts pour un temps limité sur Epic Games et Steam", items });
    return base;
  }, [games, showRecent, showEpicFree, free, roll]);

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
    const at = (arr: number[]) => { const n = [...arr]; n[ri] = ci; return n; };
    setHc(at);
    if (withScroll) setScroll(at);
  };
  const openPage = (g: Game | null) => { if (g?.free) return claim(g); if (g) { SFX.ok(); useStore.getState().openPage(g.id, "home"); } };

  const reroll = (ri: number) => {
    SFX.ok();
    setRoll((n) => n + 1);
    select(ri, 0, true);
  };

  const latest = useRef({ rows, hr, hc, item, game });
  latest.current = { rows, hr, hc, item, game };
  useEffect(() => onAction((a: Action) => {
    const s = useStore.getState();
    if (s.screen !== "home" || s.qmOpen || s.confirm || s.search || s.wheel) return;
    const { rows, hr, hc, game, item } = latest.current;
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
    } else if (a === "a" && item && !item.game) {
      press(document.getElementById("play"));
      reroll(hr);
    } else if (a === "a") {
      press(document.getElementById("play"));
      if (game?.free) claim(game);
      else if (game) { SFX.ok(); launchGame(game); }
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
    : row?.title === "Reprendre" ? (game.lastPlayed ? t("Reprendre · dernière partie le {d}", { d: shortDate(game.lastPlayed) }) : t("Reprendre"))
    : game.free ? t("Gratuit sur {store} · {why}", { store: game.free.store === "Epic" ? "Epic Games" : "Steam", why: item.why.toLowerCase() })
    : item.why || (row ? t(row.title) : "");

  return (
    <section id="home" className={`screen${visible ? "" : " off"}`} onWheel={onWheel}>
      {!rows.length ? (
        <div id="spot"><div className="label">{t("Aucun jeu pour l'instant")}</div></div>
      ) : (
        item && !game ? (
        <div id="spot" className="swap" key="reroll">
          <div className="label" id="kicker">{t("Pépites")}</div>
          <h1 className="rerollTitle">{t("Envie d'autres pépites ?")}</h1>
          <div className="facts" id="meta"><span className="fact">{t("12 autres jeux très bien notés que tu n'as jamais lancés")}</span></div>
          <div id="actions">
            <span className="btn primary cut" id="play" onClick={() => reroll(hr)}><Glyph a="a" />{t("Relancer")}</span>
          </div>
        </div>
        ) : (
        <div id="spot" className="swap" key={game?.id ?? "vide"}>
          <div className="label" id="kicker">{kicker}</div>
          {game && <Ident game={game} id="ident" />}
          <div className="facts" id="meta">
            {game?.free ? <span className="fact hl">{game.free.now ? t("Offert par {store} · à toi pour toujours une fois récupéré", { store: game.free.store === "Epic" ? "Epic Games" : "Steam" }) : t("Gratuit sur Epic Games à partir du {d}", { d: day(game.free.from) })}</span> : game && <Facts game={game} where="home" />}
          </div>
          <div id="actions">
            <span className="btn primary cut" id="play" onClick={() => game && (game.free ? claim(game) : launchGame(game))}><Glyph a="a" />{game?.free ? (game.free.now ? t("Récupérer") : t("Voir la page")) : game && !game.installed ? t("Installer") : t("Jouer")}</span>
            {!game?.free && <span className="btn cut" id="second" onClick={() => openPage(game)}><Glyph a="y" />{t("Fiche")}</span>}
            {game && !game.free && game.revScore && game.revPct !== null && REVIEW[game.revScore] && (
              <div className={`stat rev homeRev r${game.revScore}`}><b>{game.revPct} %</b><span>{t(REVIEW[game.revScore]!)}</span></div>
            )}
          </div>
        </div>
        )
      )}
      <div id="rows">
        <i className={`rowArrow up${hr > 0 ? " on" : ""}`}><svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6" /></svg></i>
        <i className={`rowArrow down${hr < rows.length - 1 ? " on" : ""}`}><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" /></svg></i>
        <div id="rowsIn" ref={rowsRef} style={{ transform: `translateY(${-offset}px)` }}>
        {rows.map((r, ri) => (
          <div key={r.title} className={`row${ri === hr ? " on" : ri < hr ? " past" : ""}`}>
            <h2>{t(r.title)}<small>{t(r.sub)}</small></h2>
            <div className="strip-wrap">
              <div
                className="strip"
                ref={(el) => { stripRefs.current[ri] = el; }}
                style={{ transform: `translateX(calc(${-Math.max(0, (scroll[ri] ?? 0) - 1)} * (var(--rh) * 460 / 215 + 1.1rem)))` }}
              >
                {r.items.map((it, ci) => !it.game ? (
                  <div key="reroll" className={`card cap addCard reroll${ri === hr && ci === (hc[ri] ?? 0) ? " focus" : ""}`}
                    onMouseEnter={() => { if (currentDevice() === "mouse" && (ri !== hr || ci !== hc[ri])) { SFX.move(); select(ri, ci, false); } }}
                    onClick={() => reroll(ri)}>
                    <svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v4h-4" /></svg>
                    <b>{t("Relancer")}</b>
                  </div>
                ) : (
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
