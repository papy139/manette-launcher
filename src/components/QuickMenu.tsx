/**
 * Paramètres (bouton Menu ≡ / touche M) : son des bandes-annonces, sons d'interface, effets,
 * volume (10 crans), plein écran, et deux panneaux : Profil et clé API Steam (SteamKey). Panneau qui glisse depuis la droite.
 */
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef, useState } from "react";
import { ICONS, type IconName } from "../icons";
import { currentDevice, onAction } from "../input";
import { moveInRow } from "../nav";
import { SFX } from "../sfx";
import { useStore } from "../store";
import { Glyph } from "./Glyph";
import { Profile } from "./Profile";
import { SPLASHES } from "./Splash";
import { SteamKey } from "./SteamKey";

type Key = "profile" | "splash" | "music" | "ui" | "fx" | "volume" | "full" | "steam";
const ITEMS: { k: Key; icon: IconName; label: string }[] = [
  { k: "profile", icon: "solo", label: "Profil" },
  { k: "splash", icon: "play", label: "Écran de chargement" },
  { k: "music", icon: "music", label: "Son des bandes-annonces" },
  { k: "ui", icon: "click", label: "Sons d'interface" },
  { k: "fx", icon: "spark", label: "Effets d'ambiance" },
  { k: "volume", icon: "vol", label: "Volume" },
  { k: "full", icon: "full", label: "Plein écran" },
  { k: "steam", icon: "key", label: "Tous mes jeux Steam" },
];

export function QuickMenu() {
  const open = useStore((s) => s.qmOpen);
  const sub = useStore((s) => s.qmSub);
  const [hasKey, setHasKey] = useState(false);
  const settings = useStore((s) => s.settings);
  const [sel, setSel] = useState(0);
  const selRef = useRef(0); // les actions lisent la sélection ici (pas d'effet de bord dans setSel)
  selRef.current = sel;
  const [full, setFull] = useState(false);

  useEffect(() => {
    document.body.classList.toggle("qm", open);
    if (open) { setSel(0); void getCurrentWindow().isFullscreen().then(setFull); invoke<boolean>("steam_key_status").then(setHasKey, () => {}); }
  }, [open]);

  const change = (i: number, dir: -1 | 1) => {
    const s = useStore.getState();
    const k = ITEMS[i]!.k;
    SFX.toggle();
    if (k === "steam" || k === "profile") return s.setQmSub(k);
    if (k === "splash") {
      const i = SPLASHES.findIndex((x) => x.k === s.settings.splash);
      return s.setSplash(SPLASHES[(i + dir + SPLASHES.length) % SPLASHES.length]!.k);
    }
    if (k === "volume") return s.setVolume(s.settings.volume + dir * 0.1);
    if (k === "full") { const w = getCurrentWindow(); void w.isFullscreen().then((f) => w.setFullscreen(!f).then(() => setFull(!f))); return; }
    s.toggleSetting(k);
  };

  useEffect(() => onAction((a) => {
    const s = useStore.getState();
    if (!s.qmOpen || s.qmSub) return;
    const cur = selRef.current;
    if (a === "up" || a === "down") {
      const n = moveInRow(cur, ITEMS.length, a === "up" ? -1 : 1);
      if (n === null) return SFX.edge();
      SFX.move();
      setSel(n);
    } else if (a === "left" || a === "right") {
      const k = ITEMS[cur]!.k;
      if (k === "volume" || k === "splash") change(cur, a === "left" ? -1 : 1);
    } else if (a === "a") {
      change(cur, 1);
    } // B (fermer) est géré par l'App, qui reçoit les actions après ce menu.
  }), []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <div id="qmDim" onClick={() => { SFX.back(); useStore.getState().setQm(false); }} />
      <aside id="qm">
        <h3>{sub === "steam" ? "Tous mes jeux Steam" : sub === "profile" ? "Profil" : "Paramètres"}</h3>
        {sub === "steam" && <SteamKey hasKey={hasKey} onKeyChange={setHasKey} />}
        {sub === "profile" && <Profile />}
        <div id="qmList" hidden={!!sub}>
          {ITEMS.map((it, i) => (
            <div key={it.k} className={`qi${i === sel ? " sel" : ""}`}
              onMouseEnter={() => { if (currentDevice() === "mouse" && sel !== i) { SFX.move(); setSel(i); } }}
              onClick={() => change(i, 1)}>
              {ICONS[it.icon]}
              <span>{it.label}</span>
              <span className="val">
                {it.k === "splash" ? (
                  <span className="txt">‹ {SPLASHES.find((x) => x.k === settings.splash)?.label} ›</span>
                ) : it.k === "profile" ? (
                  <span className="txt">{settings.name || "Joueur"}</span>
                ) : it.k === "steam" ? (
                  <span className="txt">{hasKey ? "Activé" : "Non"}</span>
                ) : it.k === "volume" ? (
                  <span className="vol">{Array.from({ length: 10 }, (_, j) => <i key={j} className={j < Math.round(settings.volume * 10) ? "on" : ""} />)}</span>
                ) : (
                  <span className={`sw${(it.k === "full" ? full : settings[it.k as "music" | "ui" | "fx"]) ? " on" : ""}`} />
                )}
              </span>
            </div>
          ))}
        </div>
        <p id="qmHint" hidden={!!sub}><Glyph a="b" /> pour fermer · <Glyph a="sound" /> coupe le son à tout moment</p>
      </aside>
    </>
  );
}
