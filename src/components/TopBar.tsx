import { useEffect, useRef, useState } from "react";
import { ICONS } from "../icons";
import { getInputScope, onAction, padConnected, setInputScope } from "../input";
import { loopOn } from "../loop";
import { moveInRow } from "../nav";
import { SFX } from "../sfx";
import { useStore, type Section } from "../store";
import { Glyph } from "./Glyph";
import { Avatar } from "./Profile";
import { locale, t } from "../i18n";

const TABS: Section[] = ["home", "lib", "fav", "rand", "stats"];

const now = (h24: boolean) => {
  const d = new Date();
  return {
    date: d.toLocaleDateString(locale(), { weekday: "short", day: "numeric", month: "short" }),
    time: d.toLocaleTimeString(h24 ? locale() : "en-US", { hour: "2-digit", minute: "2-digit", hour12: !h24 }),
  };
};

export function TopBar() {
  const screen = useStore((s) => s.screen);
  const from = useStore((s) => s.from);
  const name = useStore((s) => s.settings.name);
  const avatar = useStore((s) => s.settings.avatar);
  const h24 = useStore((s) => s.settings.clock24);
  const tabsFocus = useStore((s) => s.tabsFocus);
  const [clock, setClock] = useState(() => now(h24));
  const [pad, setPad] = useState(padConnected);
  const [sel, setSel] = useState(0);
  const selRef = useRef(0);
  selRef.current = sel;

  useEffect(() => {
    setClock(now(h24));
    const t = setInterval(() => {
      if (useStore.getState().asleep) return;
      const n = now(h24);
      setClock((c) => (c.date === n.date && c.time === n.time ? c : n));
      setPad(padConnected());
    }, 1000);
    return () => clearInterval(t);
  }, [h24]);

  // Onglets atteignables au d-pad : « haut » en butée dans un écran, puis gauche/droite + A.
  useEffect(() => {
    if (!tabsFocus) return;
    const prev = getInputScope();
    setInputScope("tabs");
    setSel(Math.max(0, TABS.indexOf(useStore.getState().screen as Section)));
    const off = onAction((a) => {
      const st = useStore.getState();
      if (a === "b" || a === "down") {
        SFX.back();
        return st.setTabsFocus(false);
      }
      if (a === "left" || a === "right") {
        const n = moveInRow(selRef.current, TABS.length, a === "left" ? -1 : 1, loopOn());
        if (n === null) return SFX.edge();
        SFX.move();
        return setSel(n);
      }
      if (a === "a") {
        SFX.rail();
        st.setScreen(TABS[selRef.current]!);
        st.setTabsFocus(false);
      }
    }, "tabs");
    return () => {
      off();
      setInputScope(prev);
    };
  }, [tabsFocus]);

  const section = screen === "page" ? from : screen;
  const go = (s: Section) => {
    // Un clic souris quitte le mode « onglets » (sinon le scope « tabs » resterait actif).
    if (tabsFocus) useStore.getState().setTabsFocus(false);
    if (screen !== s) {
      SFX.rail();
      useStore.getState().setScreen(s);
    }
  };
  return (
    <header id="top">
      <div
        id="brand"
        title={t("Profil (menu rapide)")}
        onClick={() => {
          SFX.ok();
          useStore.getState().setTabsFocus(false);
          useStore.getState().setQm(true);
          useStore.getState().setQmSub("profile");
        }}
      >
        <Avatar appid={avatar} name={name || t("Joueur")} />
        <span className="who">{name || t("Joueur")}</span>
      </div>
      <nav id="sections" className={tabsFocus ? "keyfocus" : ""}>
        <span className="lbrb">
          <Glyph a="lb" />
        </span>
        {(
          [
            ["home", t("Accueil")],
            ["lib", t("Bibliothèque")],
            ["fav", t("Favoris")],
            ["rand", "Random"],
            ["stats", t("Stats")],
          ] as [Section, string][]
        ).map(([id, label]) => (
          <b key={id} className={`${section === id ? "on" : ""}${tabsFocus && TABS[sel] === id ? " sel" : ""}`} onClick={() => go(id)}>
            {label}
          </b>
        ))}
        <span className="lbrb">
          <Glyph a="rb" />
        </span>
      </nav>
      <div id="status">
        <span id="padState" className={pad ? "on" : ""} title={t(pad ? "Manette connectée" : "Manette non connectée")}>
          {ICONS.pad}
        </span>
        <span id="clock">
          {clock.date}
          <b>{clock.time}</b>
        </span>
      </div>
    </header>
  );
}
