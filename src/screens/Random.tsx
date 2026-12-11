import { useEffect, useMemo, useRef, type CSSProperties } from "react";
import { focusGame } from "../ambience";
import { useKept } from "../kept";
import { GameArt } from "../components/Cover";
import { Glyph } from "../components/Glyph";
import { Stores } from "../components/Stores";
import { POOLS, randomList, rollDice, WANTS } from "../dice";
import { press } from "../feedback";
import { ICONS } from "../icons";
import { currentDevice, onAction, type Action } from "../input";
import { locale, t } from "../i18n";
import { moveInRow } from "../nav";
import { SFX } from "../sfx";
import { useStore, overlayOpen } from "../store";
import { loopOn } from "../loop";
import type { Game } from "../types";

export function Random() {
  const visible = useStore((s) => s.screen === "rand");
  const games = useStore((s) => s.games);
  const poolIdx = useStore((s) => s.settings.randPool);
  const moodIdx = useStore((s) => s.settings.randMood);
  const history = useStore((s) => s.settings.randHistory);
  const list = useMemo(() => randomList(games, poolIdx, moodIdx), [games, poolIdx, moodIdx]);
  const byId = useMemo(() => new Map(games.map((g) => [g.id, g] as const)), [games]);
  const recent = useMemo(
    () =>
      history
        .slice(0, 8)
        .map((id) => byId.get(id))
        .filter((g): g is Game => !!g),
    [history, byId],
  );
  const parade = useMemo(() => {
    const withArt = list.filter((g) => g.steamAppId || g.epicTall);
    const src = withArt.length >= 8 ? withArt : list;
    return Array.from({ length: Math.min(14, src.length) }, (_, i) => src[(i * 7919 + list.length) % src.length]!);
  }, [list]);
  const [zone, setZone] = useKept<"pool" | "mood" | "go" | "hist">("rand.zone", "go");
  const [hi, setHi] = useKept("rand.hi", 0);
  useEffect(() => {
    if (hi > 0 && hi >= recent.length) setHi(Math.max(0, recent.length - 1));
  }, [hi, recent.length]);

  useEffect(() => {
    if (visible) focusGame(zone === "hist" ? (recent[hi] ?? null) : null, "none");
  }, [visible, zone, hi, recent]);

  const go = () => {
    if (!list.length) {
      SFX.edge();
      return useStore.getState().showToast(t("Aucun jeu dans cette sélection"));
    }
    SFX.ok();
    press(document.getElementById("rollBtn"));
    rollDice();
  };
  const setPool = (i: number) => {
    SFX.move();
    useStore.getState().setOpt({ randPool: i });
  };
  const setMood = (i: number) => {
    SFX.move();
    useStore.getState().setOpt({ randMood: i });
  };

  const latest = useRef({ zone, hi, poolIdx, moodIdx, recent, go });
  latest.current = { zone, hi, poolIdx, moodIdx, recent, go };
  useEffect(
    () =>
      onAction((a: Action) => {
        const s = useStore.getState();
        if (s.screen !== "rand" || overlayOpen(s)) return;
        const { zone, hi, poolIdx, moodIdx, recent, go } = latest.current;
        if (a === "b") {
          if (zone === "pool") return SFX.edge();
          SFX.back();
          return setZone("pool");
        }
        if (zone === "pool" || zone === "mood") {
          if (a === "left" || a === "right") {
            const pool = zone === "pool";
            const n = moveInRow(pool ? poolIdx : moodIdx, pool ? POOLS.length : WANTS.length, a === "left" ? -1 : 1, loopOn());
            return n === null ? SFX.edge() : pool ? setPool(n) : setMood(n);
          }
          if (a === "down" || a === "a") {
            SFX.rail();
            return setZone(zone === "pool" ? "mood" : "go");
          }
          if (a === "up" && zone === "mood") {
            SFX.rail();
            return setZone("pool");
          }
          if (a === "up") {
            SFX.rail();
            return useStore.getState().setTabsFocus(true);
          }
          return undefined;
        }
        if (zone === "go") {
          if (a === "a") return go();
          if (a === "up") {
            SFX.rail();
            return setZone("mood");
          }
          if (a === "down") {
            if (!recent.length) return SFX.edge();
            SFX.rail();
            setHi(0);
            return setZone("hist");
          }
          return;
        }
        if (a === "up") {
          SFX.rail();
          return setZone("go");
        }
        if (a === "left" || a === "right") {
          const n = moveInRow(hi, recent.length, a === "left" ? -1 : 1, loopOn());
          if (n === null) return SFX.edge();
          SFX.move();
          return setHi(n);
        }
        if ((a === "a" || a === "y") && recent[hi]) {
          SFX.ok();
          s.openPage(recent[hi]!.id, "rand", true);
        }
      }),
    [],
  );

  return (
    <section id="rand" className={`screen${visible ? "" : " off"}`}>
      <div className="rdHead">
        <h2>Random</h2>
        <span>{t("Laisse le dé choisir ton prochain jeu")}</span>
      </div>
      <div className={`rdPools${zone === "pool" ? " focus" : ""}`}>
        <b>{t("Parmi")}</b>
        {POOLS.map((p, i) => (
          <span key={p.label} className={`chip${i === poolIdx ? " on" : ""}`} onClick={() => setPool(i)}>
            {t(p.label)}
          </span>
        ))}
        <small>
          {list.length.toLocaleString(locale())} {list.length > 1 ? t("jeux") : t("jeu")}
        </small>
      </div>
      <div className={`rdPools rdMoods${zone === "mood" ? " focus" : ""}`}>
        <b>{t("Envie de")}</b>
        {WANTS.map((m, i) => (
          <span key={m.label} className={`chip${i === moodIdx ? " on" : ""}`} onClick={() => setMood(i)}>
            {t(m.label)}
          </span>
        ))}
      </div>
      <div className="rdStage">
        <div className="rdParade" style={{ "--n": parade.length } as CSSProperties}>
          {[...parade, ...parade].map((g, i) => (
            <div key={i} className="card">
              <GameArt game={g} kind="library_capsule" />
            </div>
          ))}
        </div>
        <span
          id="rollBtn"
          className={`btn primary cut${zone === "go" ? " sel" : ""}`}
          onClick={go}
          onMouseEnter={() => {
            if (currentDevice() === "mouse") setZone("go");
          }}
        >
          <span className="rdDie">{ICONS.dice}</span>
          {t("Lancer le dé")}
          <span className="gl">
            <Glyph a="a" />
          </span>
        </span>
      </div>
      <div className="rdHist">
        <h3>{t("Derniers tirages")}</h3>
        {recent.length ? (
          <div className="rdHistRow">
            {recent.map((g, i) => (
              <div
                key={g.id}
                className={`card${zone === "hist" && hi === i ? " focus" : ""}`}
                onMouseEnter={() => {
                  if (currentDevice() === "mouse") {
                    setZone("hist");
                    setHi(i);
                  }
                }}
                onClick={() => {
                  SFX.ok();
                  useStore.getState().openPage(g.id, "rand", true);
                }}
              >
                <GameArt game={g} kind="library_capsule" />
                <Stores game={g} />
              </div>
            ))}
          </div>
        ) : (
          <p>{t("Tes tirages apparaîtront ici.")}</p>
        )}
      </div>
    </section>
  );
}
