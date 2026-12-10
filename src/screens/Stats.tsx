import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { gameArt } from "../art";
import { Glyph } from "../components/Glyph";
import { LABELS, LOGOS } from "../components/Stores";
import { ICONS } from "../icons";
import { onAction, type Action } from "../input";
import { locale, t } from "../i18n";
import { SFX } from "../sfx";
import { storeShares, topShares, type LibStats } from "../stats";
import { overlayOpen, useStore } from "../store";
import type { Game } from "../types";

const hours = (sec: number) => Math.round(sec / 3600).toLocaleString(locale());
const minutes = (sec: number) => Math.round(sec / 60).toLocaleString(locale());
const span = (sec: number) => (sec >= 3600 ? `${hours(sec)} h` : `${minutes(sec)} min`);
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
    <div className="stThumb" style={{ "--h": hueOf(game.name) } as CSSProperties}>
      {src && !broken ? (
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
  const listRef = useRef<HTMLDivElement>(null);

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

  useEffect(
    () =>
      onAction((a: Action) => {
        const s = useStore.getState();
        if (s.screen !== "stats" || overlayOpen(s)) return;
        if (a === "up" || a === "down") {
          const el = listRef.current;
          if (!el) return;
          const before = el.scrollTop;
          el.scrollBy({ top: a === "up" ? -120 : 120, behavior: "smooth" });
          if (el.scrollTop === before) SFX.edge();
          else SFX.move();
        }
      }),
    [],
  );

  const allShares = data ? storeShares(data.stores) : [];
  const head = allShares.filter((s) => s.pct >= 1);
  const tail = allShares.filter((s) => s.pct < 1);
  const shares = tail.length ? [...head, { store: "Autres", time: tail.reduce((n, s) => n + s.time, 0), pct: tail.reduce((n, s) => n + s.pct, 0) }] : head;
  const top = data ? topShares(data.top) : [];
  const game = (id: number) => all.find((g) => g.id === id);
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
        <span>{t("Ton temps de jeu, en un coup d'œil")}</span>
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
                        <u style={{ width: `${s.pct}%` }} />
                      </div>
                      <em>{span(s.time)}</em>
                      <b>{s.pct} %</b>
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
                      <div key={g.id} className={`stTop${i < 3 ? " podium" : ""}`}>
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
          <p className="stFoot">
            <Glyph a="a" />{" "}
            {t("{i} jeux installés sur {n} · {w} touchés cette semaine", {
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
