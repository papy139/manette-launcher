import { invoke } from "@tauri-apps/api/core";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { gameArt } from "../art";
import { LABELS, LOGOS } from "../components/Stores";
import { ICONS } from "../icons";
import { isSpacewar } from "../spacewar";
import { SpacewarArt } from "../components/SpacewarArt";
import { currentDevice, onAction, type Action } from "../input";
import { locale, t } from "../i18n";
import { launchGame } from "../launch";
import { moveInRow } from "../nav";
import { SFX } from "../sfx";
import { heatCells, storeShares, topShares, topValues, weekTrend, type LibStats } from "../stats";
import { overlayOpen, useStore } from "../store";
import type { Game } from "../types";

const hours = (sec: number) => Math.round(sec / 3600).toLocaleString(locale());
const minutes = (sec: number) => Math.round(sec / 60).toLocaleString(locale());
const span = (sec: number) => (sec >= 3600 ? `${hours(sec)} h` : `${minutes(sec)} min`);
const pct = (p: number) => (p > 0 ? `${p} %` : "< 1 %");
const hueOf = (name: string) => [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 360;

/** Icône de magasin : logo officiel, à défaut un pictogramme plutôt qu'une initiale. */
const FALLBACK_ICON: Record<string, keyof typeof ICONS> = { Inconnu: "flag", Xbox: "pad", "Amazon Games": "tag", "Steam Shortcuts": "key" };

function StoreIcon({ store }: { store: string }) {
  const logo = LOGOS[store];
  if (logo)
    return (
      <i className="lg">
        <svg viewBox="0 0 24 24">
          <path d={logo} />
        </svg>
      </i>
    );
  return <i className="ic">{ICONS[FALLBACK_ICON[store] ?? "key"]}</i>;
}

/** Vignette : la jaquette si elle existe, sinon une pastille colorée avec l'initiale. */
function Thumb({ game, name }: { game: Game; name: string }) {
  const src = gameArt(game, "library_capsule");
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [src]);
  return (
    <div className="stThumb" style={{ "--h": hueOf(name) } as CSSProperties}>
      {isSpacewar(game) ? (
        <SpacewarArt />
      ) : src && !broken ? (
        <img alt="" src={src} loading="lazy" decoding="async" onError={() => setBroken(true)} />
      ) : (
        <i>{[...name.trim()][0]?.toUpperCase() ?? "?"}</i>
      )}
    </div>
  );
}

export function Stats() {
  const visible = useStore((s) => s.screen === "stats");
  const all = useStore((s) => s.allGames);
  const [data, setData] = useState<LibStats | null>(null);
  const [hi, setHi] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const picked = useRef<number | null>(null);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    invoke<LibStats>("stats").then(
      (s) => alive && setData(s),
      () => alive && setData(null),
    );
    return () => {
      alive = false;
    };
  }, [visible]);

  const shares = data
    ? storeShares(data.stores)
        .filter((s) => s.time >= 60)
        .slice(0, 5)
    : [];
  const top = data ? topShares(data.top).slice(0, 5) : [];
  const game = (id: number) => all.find((g) => g.id === id);
  const pick = (i: number) => {
    picked.current = top[i]?.id ?? null;
    const row = listRef.current?.querySelectorAll<HTMLElement>(".stTop")[i];
    row?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    setHi(i);
  };
  const latest = useRef({ hi, top, pick });
  latest.current = { hi, top, pick };

  // Revenir depuis une fiche (ou rouvrir l'écran) doit retomber sur le jeu choisi.
  useEffect(() => {
    if (!data || !top.length) return;
    const i = top.findIndex((g) => g.id === picked.current);
    const n = i >= 0 ? i : 0;
    setHi(n);
    requestAnimationFrame(() => listRef.current?.querySelectorAll<HTMLElement>(".stTop")[n]?.scrollIntoView({ block: "nearest" }));
  }, [data, top.length]);

  useEffect(
    () =>
      onAction((a: Action) => {
        const s = useStore.getState();
        if (s.screen !== "stats" || overlayOpen(s)) return;
        const { hi, top, pick } = latest.current;
        const sel = top[hi];
        if (a === "up" || a === "down") {
          const n = moveInRow(hi, top.length, a === "up" ? -1 : 1);
          if (n === null && a === "up") {
            SFX.rail();
            return useStore.getState().setTabsFocus(true);
          }
          if (n === null) return SFX.edge();
          SFX.move();
          return pick(n);
        }
        if (!sel) return;
        if (a === "a") {
          const full = useStore.getState().allGames.find((g) => g.id === sel.id);
          if (!full) return SFX.edge();
          return launchGame(full);
        }
        if (a === "y") {
          SFX.ok();
          picked.current = sel.id;
          s.openPage(sel.id, "stats");
        }
      }),
    [],
  );

  const cells = data ? heatCells(data.days) : [];
  const trend = data ? weekTrend(data) : null;
  const genres = useMemo(
    () =>
      topValues(
        all.map((g) => g.genre ?? ""),
        3,
      ).filter((g) => g.value.length > 1),
    [all],
  );
  const padShare = useMemo(() => (all.length ? Math.round((all.filter((g) => (g.controller ?? g.pad ?? 0) >= 2).length / all.length) * 100) : 0), [all]);
  const launched = data && data.library ? Math.round((data.played / data.library) * 100) : 0;

  const cards: { value: string; label: string; icon: keyof typeof ICONS; accent?: boolean }[] = data
    ? [
        { value: hours(data.playtime), label: t("heures de jeu"), icon: "clock", accent: true },
        { value: data.played.toLocaleString(locale()), label: t("jeux joués"), icon: "play" },
        { value: data.launches.toLocaleString(locale()), label: t("lancements"), icon: "dice" },
        { value: data.installed.toLocaleString(locale()), label: t("jeux installés"), icon: "down" },
      ]
    : [];

  return (
    <section id="stats" className={`screen${visible ? "" : " off"}`}>
      <div className="stHead">
        <h2>{t("Statistiques")}</h2>
      </div>
      {!data ? (
        <p className="stEmpty">{t("Lecture de la bibliothèque…")}</p>
      ) : (
        <>
          <div className="stHero">
            {cards.map((c) => (
              <div key={c.label} className={`stCard${c.accent ? " acc" : ""}`}>
                <span className="stIco">{ICONS[c.icon]}</span>
                <b>{c.value}</b>
                <i>{c.label}</i>
              </div>
            ))}
          </div>
          <div className="stWeek">
            <div className="stPanel">
              <h3>{t("Ton activité sur 12 mois")}</h3>
              <div className="stHeat">
                {cells.map((c) => (
                  <i key={c.date} className={`l${c.level}`} style={{ gridColumn: c.col + 1, gridRow: c.row + 1 }} title={`${c.date} · ${span(c.seconds)}`} />
                ))}
              </div>
              <div className="stHeatLegend">
                <span>{t("moins")}</span>
                {[0, 1, 2, 3, 4].map((l) => (
                  <i key={l} className={`l${l}`} />
                ))}
                <span>{t("plus")}</span>
              </div>
            </div>
            <div className="stPanel">
              <h3>{t("Cette semaine")}</h3>
              <b className="stBig">{span(data.week_seconds)}</b>
              <p className="stDelta">
                {trend === null ? t("pas de semaine précédente") : t("{n} % vs la semaine dernière", { n: `${trend > 0 ? "+" : ""}${trend}` })}
              </p>
              <div className="stMini">
                <div>
                  <b>{span(data.avg_play)}</b>
                  <i>{t("moyenne par session")}</i>
                </div>
                <div>
                  <b>{span(data.longest_play)}</b>
                  <i>{t("plus longue session")}</i>
                </div>
                <div>
                  <b>{data.plays.toLocaleString(locale())}</b>
                  <i>{t("sessions")}</i>
                </div>
              </div>
            </div>
          </div>
          <div className="stRows">
            <div className="stPanel">
              <h3>{t("Temps par magasin")}</h3>
              <div className="stList">
                {shares.length ? (
                  shares.map((s) => (
                    <div key={s.store} className="stStore">
                      <StoreIcon store={s.store} />
                      <span>{t(LABELS[s.store] ?? s.store)}</span>
                      <div className="stBar">
                        <u style={{ width: `${Math.max(s.pct, 1)}%` }} />
                      </div>
                      <em>{span(s.time)}</em>
                      <b>{pct(s.pct)}</b>
                    </div>
                  ))
                ) : (
                  <p className="stEmpty">{t("Aucun temps de jeu enregistré")}</p>
                )}
              </div>
            </div>
            <div className="stPanel">
              <h3>{t("Tes jeux les plus joués")}</h3>
              <div className="stList" ref={listRef}>
                {top.length ? (
                  top.map((g, i) => {
                    const full = game(g.id);
                    return (
                      <div
                        key={g.id}
                        className={`stTop${i < 3 ? " podium" : ""}${i === hi ? " sel" : ""}`}
                        onMouseEnter={() => {
                          if (currentDevice() === "mouse" && i !== hi) setHi(i);
                        }}
                        onClick={() => {
                          SFX.ok();
                          picked.current = g.id;
                          useStore.getState().openPage(g.id, "stats");
                        }}
                      >
                        <b>{i + 1}</b>
                        {full ? <Thumb game={full} name={g.name} /> : null}
                        <span>{g.name}</span>
                        <div className="stBar">
                          <u style={{ width: `${g.pct}%` }} />
                        </div>
                        <em>{hours(g.time)} h</em>
                      </div>
                    );
                  })
                ) : (
                  <p className="stEmpty">{t("Lance un jeu pour voir tes statistiques")}</p>
                )}
              </div>
            </div>
          </div>
          <p className="stProfile">
            <span>
              {t("Genres")} : {genres.length ? genres.map((g) => g.value).join(", ") : "—"}
            </span>
            <span>
              {t("Manette")} : {padShare} %
            </span>
            <span>
              {t("Lancés")} : {launched} %
            </span>
          </p>
          <p className="stFoot">
            {t("{i} jeux installés sur {n} · {w} lancés cette semaine", {
              i: data.installed.toLocaleString(locale()),
              n: data.library.toLocaleString(locale()),
              w: data.week.toLocaleString(locale()),
            })}
          </p>
        </>
      )}
    </section>
  );
}
