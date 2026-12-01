/**
 * Panneau « Profil » des paramètres : le pseudo (champ texte) et l'avatar : une photo importée,
 * l'initiale, ou la jaquette d'un des jeux les plus joués. Tout est enregistré tout de suite (réglages locaux).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { currentDevice, onAction } from "../input";
import { artUrl } from "../art";
import { ICONS } from "../icons";
import { moveInGrid } from "../nav";
import { SFX } from "../sfx";
import { useStore } from "../store";
import { Glyph } from "./Glyph";

const COLS = 5;
const MAX_NAME = 20;

/** Avatar : photo importée ("photo"), image d'un jeu (appid) ou, sans avatar, l'initiale du pseudo. */
export function Avatar({ appid, name, className }: { appid: string | null; name: string; className?: string }) {
  const photo = useStore((s) => s.settings.photo);
  const src = appid === "photo" ? photo : appid ? artUrl(appid, "library_capsule") : null;
  return src
    ? <img className={`av ${className ?? ""}`} alt="" src={src} />
    : <i className={`av ${className ?? ""}`}>{[...name.trim()][0]?.toUpperCase() ?? "?"}</i>;
}

/** Photo choisie → carré centré de 256 px en JPEG (data URL, quelques dizaines de Ko). */
async function squarePhoto(file: File): Promise<string> {
  const img = await createImageBitmap(file);
  const side = Math.min(img.width, img.height), size = 256;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  c.getContext("2d")!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
  return c.toDataURL("image/jpeg", 0.88);
}

export function Profile() {
  const games = useStore((s) => s.games);
  const { name, avatar, photo } = useStore((s) => s.settings);
  // « importer », la photo importée s'il y en a une, l'initiale (null), puis les jeux les plus joués
  const choices = useMemo(() => {
    const head: (string | null)[] = ["import", ...(photo ? ["photo"] : []), null];
    const top = games.filter((g) => g.steamAppId && g.playtime > 0).sort((a, b) => b.playtime - a.playtime);
    return [...head, ...top.slice(0, 20 - head.length).map((g) => g.steamAppId!)];
  }, [games, photo]);
  const file = useRef<HTMLInputElement>(null);
  const onFile = (f: File | undefined) => {
    if (!f) return;
    squarePhoto(f).then(
      (data) => { SFX.win(); useStore.getState().setProfile({ photo: data, avatar: "photo" }); },
      () => { SFX.edge(); useStore.getState().showToast("Cette image est illisible"); },
    );
  };
  const [sel, setSel] = useState(-1); // -1 = le champ du pseudo, sinon une case de la grille
  const field = useRef<HTMLInputElement>(null);
  const latest = useRef({ sel, choices });
  latest.current = { sel, choices };

  useEffect(() => { if (sel !== -1) field.current?.blur(); }, [sel]);

  const pick = (i: number) => {
    setSel(i);
    const c = choices[i] ?? null;
    if (c === "import") { SFX.ok(); file.current?.click(); return; } // sélecteur de fichiers de Windows
    SFX.toggle();
    useStore.getState().setProfile({ avatar: c });
  };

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
      <div className="label">Avatar · votre photo ou vos jeux les plus joués</div>
      <div className="avGrid">
        {choices.map((c, i) => (
          <span key={c ?? "none"} className={`avCell${sel === i ? " sel" : ""}${c === avatar ? " on" : ""}`}
            onMouseEnter={hover(i)} onClick={() => pick(i)}>
            {c === "import" ? <i className="av add">{ICONS.photo}</i> : <Avatar appid={c} name={name || "Joueur"} />}
          </span>
        ))}
      </div>
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
      <p className="qmText dim"><Glyph a="a" /> pour choisir · <Glyph a="b" /> pour revenir</p>
    </div>
  );
}
