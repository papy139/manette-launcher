import { useEffect, useState } from "react";
import { ICONS } from "../icons";
import { padConnected } from "../input";
import { SFX } from "../sfx";
import { useStore, type Section } from "../store";
import { Glyph } from "./Glyph";
import { Avatar } from "./Profile";
import { locale, t } from "../i18n";

const now = (h24: boolean) => {
  const d = new Date();
  return { date: d.toLocaleDateString(locale(), { weekday: "short", day: "numeric", month: "short" }), time: d.toLocaleTimeString(h24 ? locale() : "en-US", { hour: "2-digit", minute: "2-digit", hour12: !h24 }) };
};

export function TopBar() {
  const screen = useStore((s) => s.screen);
  const from = useStore((s) => s.from);
  const music = useStore((s) => s.settings.music);
  const { name, avatar } = useStore((s) => s.settings);
  const h24 = useStore((s) => s.settings.clock24);
  const [clock, setClock] = useState(() => now(h24));
  const [pad, setPad] = useState(false);
  useEffect(() => {
    setClock(now(h24));
    const t = setInterval(() => { setClock(now(h24)); setPad(padConnected()); }, 1000);
    return () => clearInterval(t);
  }, [h24]);
  const section = screen === "page" ? from : screen;
  const go = (s: Section) => { if (screen !== s) { SFX.rail(); useStore.getState().setScreen(s); } };
  return (
    <header id="top">
      <div id="brand" title={t("Profil (menu rapide)")} onClick={() => { SFX.ok(); useStore.getState().setQm(true); useStore.getState().setQmSub("profile"); }}>
        <Avatar appid={avatar} name={name || t("Joueur")} />{name || t("Joueur")}
      </div>
      <nav id="sections">
        <span className="lbrb"><Glyph a="lb" /></span>
        <b className={section === "home" ? "on" : ""} onClick={() => go("home")}>{t("Accueil")}</b>
        <b className={section === "lib" ? "on" : ""} onClick={() => go("lib")}>{t("Bibliothèque")}</b>
        <b className={section === "fav" ? "on" : ""} onClick={() => go("fav")}>{t("Favoris")}</b>
        <b className={section === "rand" ? "on" : ""} onClick={() => go("rand")}>Random</b>
        <span className="lbrb"><Glyph a="rb" /></span>
      </nav>
      <div id="status">
        <span id="padState" className={pad ? "on" : ""} title={t(pad ? "Manette branchée" : "Aucune manette")}>{ICONS.pad}</span>
        <span id="snd" style={{ opacity: music ? 1 : 0.5 }}>{music ? ICONS.vol : ICONS.mute}</span>
        <span id="clock">{clock.date}<b>{clock.time}</b></span>
      </div>
    </header>
  );
}
