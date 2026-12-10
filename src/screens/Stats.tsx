import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { GameArt } from "../components/Cover";
import { Glyph } from "../components/Glyph";
import { LABELS, LOGOS } from "../components/Stores";
import { onAction, type Action } from "../input";
import { locale, t } from "../i18n";
import { SFX } from "../sfx";
import { storeShares, topShares, type LibStats } from "../stats";
import { overlayOpen, useStore } from "../store";

const hours = (sec: number) => Math.round(sec / 3600).toLocaleString(locale());
const minutes = (sec: number) => Math.round(sec / 60).toLocaleString(locale());
const span = (sec: number) => (sec >= 3600 ? `${hours(sec)} h` : `${minutes(sec)} min`);

export function Stats() {
  const visible = useStore((s) => s.screen === "stats");
  const all = useStore((s) => s.allGames);
  const [data, setData] = useState<LibStats | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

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
          const el = scroller.current;
          if (!el) return;
          const before = el.scrollTop;
          el.scrollBy({ top: a === "up" ? -180 : 180, behavior: "smooth" });
          if (el.scrollTop === before) SFX.edge();
          else SFX.move();
        }
      }),
    [],
  );

  const shares = data ? storeShares(data.stores).filter((s) => s.time >= 3600) : [];
  const top = data ? topShares(data.top) : [];
  const game = (id: number) => all.find((g) => g.id === id);

  return (
    <section id="stats" className={`screen${visible ? "" : " off"}`} ref={scroller}>
      <div className="stHead">
        <h2>{t("Statistiques")}</h2>
        <span>{t("Ton temps de jeu, en un coup d'œil")}</span>
      </div>
      {!data ? (
        <p className="stEmpty">{t("Lecture de la bibliothèque…")}</p>
      ) : (
        <>
          <div className="stHero">
            <div className="stCard acc">
              <b>{hours(data.playtime)}</b>
              <i>{t("heures de jeu")}</i>
            </div>
            <div className="stCard">
              <b>{data.played.toLocaleString(locale())}</b>
              <i>{t("jeux joués")}</i>
            </div>
            <div className="stCard">
              <b>{data.launches.toLocaleString(locale())}</b>
              <i>{t("lancements")}</i>
            </div>
            <div className="stCard">
              <b>{data.installed.toLocaleString(locale())}</b>
              <i>{t("jeux installés")}</i>
            </div>
          </div>
          <div className="stRows">
            <div className="stPanel">
              <h3>{t("Temps par magasin")}</h3>
              <div className="stList">
                {shares.length ? (
                  shares.map((s) => (
                    <div key={s.store} className="stStore">
                      <i>
                        {LOGOS[s.store] ? (
                          <svg viewBox="0 0 24 24">
                            <path d={LOGOS[s.store]} />
                          </svg>
                        ) : (
                          <b>{s.store[0]}</b>
                        )}
                      </i>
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
              <div className="stList">
                {top.length ? (
                  top.map((g, i) => {
                    const full = game(g.id);
                    return (
                      <div key={g.id} className="stTop">
                        <b>{i + 1}</b>
                        <div className="stThumb">{full ? <GameArt game={full} kind="library_capsule" /> : null}</div>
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
