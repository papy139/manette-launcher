import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { focusGame } from "../ambience";
import { useExeIcon } from "../components/DefaultArt";
import { GameEdit } from "../components/GameEdit";
import { Glyph } from "../components/Glyph";
import { gameArt } from "../art";
import { Ident } from "../components/Ident";
import { press } from "../feedback";
import { Facts, ICONS, sizeLabel } from "../icons";
import { currentDevice, onAction, type Action } from "../input";
import { rollDice } from "../dice";
import { launchGame } from "../launch";
import { setFrameShot, setVolumeTarget } from "../media";
import { locale, t } from "../i18n";
import { moveInRow } from "../nav";
import { knownTime, inLang, shortPath } from "../rails";
import { SFX } from "../sfx";
import { getMeta, type SteamMeta } from "../steam";
import { loadGames, useStore } from "../store";
import type { Game } from "../types";

const DUR_SHORT: Record<string, [ReactNode, string]> = { C: ["<10h", "Pour le finir"], M: ["10-30h", "Pour le finir"], L: ["30h+", "Pour le finir"] };
const shortDate = (s: number) => new Date(s * 1000).toLocaleDateString(locale(), { day: "numeric", month: "short" });

type Btn = "play" | "dice" | "fav" | "store" | "edit" | "hide";

export const REVIEW: Record<number, string> = { 9: "Extrêmement positif", 8: "Très positif", 7: "Positif", 6: "Plutôt positif", 5: "Moyen", 4: "Plutôt négatif", 3: "Négatif", 2: "Très négatif", 1: "Extrêmement négatif" };
const count = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(".", t(","))} M` : n >= 1e3 ? `${Math.round(n / 1e3)} k` : String(n));

export function Page() {
  const visible = useStore((s) => s.screen === "page");
  const game = useStore((s) => s.games.find((g) => g.id === s.pageGameId) ?? s.hiddenGames.find((g) => g.id === s.pageGameId) ?? null);
  const [meta, setMeta] = useState<SteamMeta | null>(null);
  const [zone, setZone] = useState<"btn" | "shot">("btn");
  const [idx, setIdx] = useState(0);
  const [pop, setPop] = useState(0);
  const reader = useStore((s) => s.reader);
  const descRef = useRef<HTMLParagraphElement>(null);
  const readRef = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  const pageDice = useStore((s) => s.pageDice);
  const manual = !!game?.stores.split(",").includes("Manuel");
  const exeIcon = useExeIcon(game && !gameArt(game, "library_hero") ? game.exe : null);
  const keys: Btn[] = game?.egg ? ["fav", "hide"] : ["play", ...(pageDice ? ["dice" as const] : []), manual ? "edit" : "store", "fav", "hide"];
  const [editing, setEditing] = useState<false | "edit" | "new">(false);

  useEffect(() => {
    setMeta(null);
    let alive = true;
    if (game?.steamAppId) void getMeta(game.steamAppId).then((m) => { if (alive) setMeta(m); });
    return () => { alive = false; };
  }, [game?.id, game?.steamAppId]);

  useEffect(() => {
    const ed = useStore.getState().pageEdit;
    setEditing(visible && !!game && ed === game.id ? "new" : false);
    if (visible && ed !== null) useStore.setState({ pageEdit: null });
    if (visible && game) { setZone("btn"); setIdx(0); focusGame(game, "page"); }
    if (!visible) { setFrameShot(null); setVolumeTarget("home", 600); }
  }, [visible, game?.id]);
  useEffect(() => { if (visible && game) focusGame(game, "page"); }, [game?.steamAppId, game?.customArt, game?.pick]);

  const raw = meta?.desc || game?.epicDesc || "";
  const lang = useStore((s) => s.settings.lang);
  const [desc, setDesc] = useState(raw);
  useEffect(() => {
    if (!raw || inLang(raw, lang)) return setDesc(raw);
    setDesc("");
    let alive = true;
    invoke<string>("translate", { text: raw, to: lang }).then((out) => { if (alive) setDesc(out); }, () => { if (alive) setDesc(raw); });
    return () => { alive = false; };
  }, [raw, lang]);

  useEffect(() => {
    const el = descRef.current;
    setLong(!!el && el.scrollHeight > el.clientHeight + 2);
  }, [desc, game?.id, visible]);

  const shots = meta?.shots ?? [];
  useEffect(() => {
    if (!visible) return;
    const shot = zone === "shot" ? shots[idx] ?? null : null;
    setFrameShot(shot);
    setVolumeTarget(shot ? "shot" : "page", shot ? 500 : 600);
  }, [visible, zone, idx, meta]);

  const act = (i: number, g: Game) => {
    const { showToast } = useStore.getState();
    const k = latest.current.keys[i];
    press(document.querySelectorAll("#pActions .btn")[i]);
    if (k === "play") { SFX.ok(); launchGame(g); }
    if (k === "dice") { SFX.ok(); rollDice(); }
    if (k === "fav") {
      const v = !g.favorite;
      v ? SFX.love() : SFX.unlove();
      useStore.getState().setFavorite(g.id, v);
      setPop((p) => (v ? p + 1 : -Math.abs(p) - 1));
      invoke("set_favorite", { gameId: g.id, favorite: v }).then(
        () => showToast(v ? t("Ajouté aux favoris") : t("Retiré des favoris"), v ? "heart" : undefined),
        () => { useStore.getState().setFavorite(g.id, !v); showToast(t("Impossible d'enregistrer")); },
      );
    }
    if (k === "edit") { SFX.ok(); setEditing("edit"); }
    if (k === "hide") {
      const v = !g.hidden;
      SFX.toggle();
      invoke("set_hidden", { gameId: g.id, hidden: v }).then(
        () => {
          showToast(v ? t("{name} masqué · Paramètres > Avancé > Jeux masqués pour le retrouver", { name: g.name }) : t("{name} n'est plus masqué", { name: g.name }));
          if (v) useStore.getState().closePage();
          void loadGames();
        },
        () => showToast(t("Impossible d'enregistrer")),
      );
    }
    if (k === "store") {
      SFX.ok();
      invoke("open_store", { gameId: g.id }).catch(() => showToast(t("Impossible d'ouvrir la page du magasin")));
    }
  };

  const latest = useRef({ zone, idx, shots, game, keys, long, visible });
  latest.current = { zone, idx, shots, game, keys, long, visible };
  useEffect(() => onAction((a: Action) => {
    const s = useStore.getState();
    if (s.screen !== "page" || s.qmOpen || s.confirm || s.search || s.wheel) return;
    const { zone, idx, shots, game, keys } = latest.current;
    if (!game || !latest.current.visible) return;
    if (s.reader) {
      if (a === "up" || a === "down") readRef.current?.scrollBy({ top: (a === "up" ? -1 : 1) * innerHeight * 0.25, behavior: "smooth" });
      return;
    }
    if (a === "y") {
      if (!latest.current.long) return SFX.edge();
      SFX.ok();
      return s.setReader(true);
    }
    if (a === "left" || a === "right") {
      const n = moveInRow(idx, zone === "btn" ? keys.length : shots.length, a === "left" ? -1 : 1);
      if (n === null) return SFX.edge();
      SFX.move();
      setIdx(n);
    } else if (a === "down") {
      if (zone === "shot" || !shots.length) return SFX.edge();
      SFX.rail(); setZone("shot"); setIdx(0);
    } else if (a === "up") {
      if (zone === "btn") return SFX.edge();
      SFX.rail(); setZone("btn"); setIdx(0);
    } else if (a === "a" && zone === "btn") {
      act(idx, game);
    }
  }), []);

  if (!game) return <section id="page" className="screen off" />;
  const year = meta?.date.match(/\d{4}/)?.[0];
  const credit = [meta?.dev.split(",")[0]?.trim(), year].filter(Boolean).join(" · ");
  const dur = game.duration ? DUR_SHORT[game.duration] : undefined;
  const why = game.pitch && !/clavier|souris/i.test(game.pitch) ? game.pitch : null;
  const known = knownTime(game);
  const stats: [ReactNode, string, boolean][] = game.egg !== undefined ? [["?", "???", true], ["?", "? ??", false]] : [
    ...(game.playtime > 0 || known ? [[game.playtime >= 3600 ? `${Math.round(game.playtime / 3600)} h` : game.playtime > 0 ? "< 1 h" : "0 h", game.playtime ? "Jouées" : "Jamais lancé", true] as [ReactNode, string, boolean]] : []),
    ...(game.lastPlayed ? [[shortDate(game.lastPlayed), "Dernière partie", false] as [ReactNode, string, boolean]] : []),
    ...(dur ? [[`${game.durGuess ? "~" : ""}${dur[0]}`, dur[1], false] as [ReactNode, string, boolean]] : []),
    ...(game.size ? [[sizeLabel(game.size), game.installed ? "Sur le disque" : "À prévoir", false] as [ReactNode, string, boolean]]
      : !game.installed && (game.estSize || meta?.storage) ? [[`~${sizeLabel((game.estSize || meta?.storage)!)}`, "À prévoir", false] as [ReactNode, string, boolean]] : []),
    ...(game.installed && game.needsUpdate ? [[game.updateSize ? sizeLabel(game.updateSize) : ICONS.down, game.updateSize ? "Mise à jour" : "Mise à jour à faire", false] as [ReactNode, string, boolean]] : []),
    ...(!game.revScore && meta?.metacritic ? [[String(meta.metacritic), "Metacritic", false] as [ReactNode, string, boolean]] : []),
  ];
  const review = game.revScore && game.revPct !== null ? game : null;
  const LABEL: Record<Btn, string> = { play: game.installed ? "Jouer" : "Installer", dice: "Relancer", fav: "Favori", store: "Magasin", edit: "Modifier", hide: game.hidden ? "Ne plus masquer" : "Masquer" };
  const hover = (z: "btn" | "shot", i: number) => {
    if (currentDevice() === "mouse" && (zone !== z || idx !== i)) { SFX.move(); setZone(z); setIdx(i); }
  };

  return (
    <section id="page" className={`screen${visible ? "" : " off"}`}>
      <div id="pMain">
        <Ident game={game} id="pIdent" />
        {credit && <div id="pCredit">{credit}</div>}
        <>
          {game.note && <div className="label">{t("Ma note")}</div>}
          {game.note && <p id="pWhy">{game.note}</p>}
          {why && <div className="label">{t("Pourquoi y jouer")}</div>}
          {why && <p id="pWhy">{why}</p>}
          {desc && <p id="pDesc" className={long ? "long" : ""} ref={descRef}>{desc}</p>}
          {long && <span id="pMore" onClick={() => { SFX.ok(); useStore.getState().setReader(true); }}><Glyph a="y" /> {t("Lire la suite")}</span>}
        </>
        <div className="facts" id="pFacts"><Facts game={game} where="page" /></div>
        {game.exe && <div id="pPath" title={game.exe}><span>{t("Emplacement")}</span>{shortPath(game.exe)}</div>}
        <div id="pActions" className={keys.length > 4 ? "many" : ""}>
          {keys.map((k, i) => (
            <span key={i} className={`btn cut${zone === "btn" && idx === i ? " sel" : ""}${k === "fav" ? ` heartBtn${game.favorite ? " on" : ""}` : ""}${k === "dice" ? " diceBtn" : ""}`}
              title={t(LABEL[k])} onMouseEnter={() => hover("btn", i)} onClick={() => act(i, game)}>
              <span className="gl"><Glyph a="a" /></span>
              {k === "dice" && ICONS.dice}
              {k === "fav" && (
                <span className="heart" key={pop}>
                  {ICONS.heart}
                  {pop > 0 && game.favorite && Array.from({ length: 8 }, (_, k) => <i key={k} style={{ "--k": k } as CSSProperties}>{ICONS.heart}</i>)}
                </span>
              )}
              {k !== "fav" && t(LABEL[k])}
            </span>
          ))}
        </div>
      </div>
      {editing && visible && <GameEdit game={game} fresh={editing === "new"} onClose={() => setEditing(false)} />}
      {visible && game.egg !== undefined && <div id="pExe" className="mys"><b>?</b></div>}
      {exeIcon && <div id="pExe"><img className="exeBg" alt="" src={exeIcon} /><img className="exeIco" alt="" src={exeIcon} /></div>}
      <aside id="pStats" className={stats.length + (review ? 1 : 0) >= 5 ? "many" : ""}>
        {review && (
          <div className={`stat rev r${review.revScore}`} title={t("{n} avis Steam", { n: count(review.revCount ?? 0) })}>
            <b>{review.revPct} %</b><span>{t(REVIEW[review.revScore!]!)}</span>
          </div>
        )}
        {stats.map(([v, l, hl]) => (
          <div key={l} className={`stat${hl ? " hl" : ""}${l === "À prévoir" ? " dim" : ""}${l.startsWith("Mise à jour") ? " warn" : ""}`}><b>{v}</b><span>{t(l)}</span></div>
        ))}
      </aside>
      {shots.length > 0 && (
        <div id="pShots">
          <div className="label">{t("Captures")}</div>
          <div id="pShotsRow">
            {shots.map((u, i) => (
              <div key={u} className={`shot${zone === "shot" && idx === i ? " sel" : ""}`} style={{ backgroundImage: `url("${u}")` }}
                onMouseEnter={() => hover("shot", i)} />
            ))}
          </div>
        </div>
      )}
      {reader && (
        <div id="reader" onClick={(e) => { if (e.target === e.currentTarget) { SFX.back(); useStore.getState().setReader(false); } }}>
          <div className="rdBox" ref={readRef}>
            <h2>{game.name}</h2>
            <p>{desc}</p>
          </div>
          <p className="rdHint"><Glyph a="b" /> {t("fermer · haut / bas pour défiler")}</p>
        </div>
      )}
    </section>
  );
}
