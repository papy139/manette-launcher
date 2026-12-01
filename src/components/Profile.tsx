/**
 * Panneau « Profil » du menu rapide : le pseudo (champ texte) et l'avatar, choisi parmi les
 * jaquettes des jeux les plus joués. Tout est enregistré tout de suite (réglages locaux).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { currentDevice, onAction } from "../input";
import { CDN } from "../media";
import { moveInGrid } from "../nav";
import { SFX } from "../sfx";
import { useStore } from "../store";
import { Glyph } from "./Glyph";

const COLS = 5;
const MAX_NAME = 20;

/** Avatar : image d'un jeu (appid) ou, sans avatar, l'initiale du pseudo. */
export function Avatar({ appid, name, className }: { appid: string | null; name: string; className?: string }) {
  return appid
    ? <img className={`av ${className ?? ""}`} alt="" src={CDN(appid) + "library_600x900.jpg"} />
    : <i className={`av ${className ?? ""}`}>{[...name.trim()][0]?.toUpperCase() ?? "?"}</i>;
}

export function Profile() {
  const games = useStore((s) => s.games);
  const { name, avatar } = useStore((s) => s.settings);
  // null (initiale) puis les jeux Steam (ou retrouvés sur Steam) les plus joués
  const choices = useMemo(
    () => [null, ...games.filter((g) => g.steamAppId && g.playtime > 0).sort((a, b) => b.playtime - a.playtime).slice(0, 19).map((g) => g.steamAppId!)],
    [games],
  );
  const [sel, setSel] = useState(-1); // -1 = le champ du pseudo, sinon une case de la grille
  const field = useRef<HTMLInputElement>(null);
  const latest = useRef({ sel, choices });
  latest.current = { sel, choices };

  useEffect(() => { if (sel !== -1) field.current?.blur(); }, [sel]);

  const pick = (i: number) => { SFX.toggle(); setSel(i); useStore.getState().setProfile({ avatar: choices[i] ?? null }); };

  useEffect(() => onAction((a) => {
    const s = useStore.getState();
    if (!s.qmOpen || s.qmSub !== "profile") return;
    const { sel, choices } = latest.current;
    if (a === "a") {
      if (sel === -1) { SFX.ok(); field.current?.focus(); } else pick(sel);
      return;
    }
    if (a !== "up" && a !== "down" && a !== "left" && a !== "right") return;
    if (sel === -1) {
      if (a !== "down") return SFX.edge();
      SFX.rail();
      return setSel(0);
    }
    const n = moveInGrid(sel, choices.length, COLS, a);
    if (n === "out-up") { SFX.rail(); return setSel(-1); }
    if (n === null) return SFX.edge();
    SFX.move();
    setSel(n);
  }), []); // eslint-disable-line react-hooks/exhaustive-deps

  const hover = (i: number) => () => { if (currentDevice() === "mouse" && sel !== i) { SFX.move(); setSel(i); } };
  return (
    <div id="profile">
      <div className="profHead">
        <Avatar appid={avatar} name={name} className="big" />
        <b>{name || "Joueur"}</b>
      </div>
      <div className="label">Pseudo</div>
      <div className={`qi${sel === -1 ? " sel" : ""}`} onMouseEnter={hover(-1)} onClick={() => field.current?.focus()}>
        <input ref={field} id="nameField" type="text" spellCheck={false} autoComplete="off" maxLength={MAX_NAME}
          value={name} placeholder="Joueur" onFocus={() => setSel(-1)}
          onChange={(e) => useStore.getState().setProfile({ name: e.target.value })} />
      </div>
      <div className="label">Avatar · tiré de vos jeux les plus joués</div>
      <div className="avGrid">
        {choices.map((c, i) => (
          <span key={c ?? "none"} className={`avCell${sel === i ? " sel" : ""}${c === avatar ? " on" : ""}`}
            onMouseEnter={hover(i)} onClick={() => pick(i)}>
            <Avatar appid={c} name={name || "Joueur"} />
          </span>
        ))}
      </div>
      <p className="qmText dim"><Glyph a="a" /> pour choisir · <Glyph a="b" /> pour revenir</p>
    </div>
  );
}
