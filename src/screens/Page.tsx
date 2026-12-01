import { EGG_APPID, EggPitch } from "../components/Cracktro";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { focusGame } from "../ambience";
import { Glyph } from "../components/Glyph";
import { Ident } from "../components/Ident";
import { press } from "../feedback";
import { Facts, ICONS } from "../icons";
import { currentDevice, onAction, type Action } from "../input";
import { rollDice } from "../dice";
import { launchGame } from "../launch";
import { setFrameShot, setVolumeTarget } from "../media";
import { moveInRow } from "../nav";
import { knownTime } from "../rails";
import { SFX } from "../sfx";
import { getMeta, type SteamMeta } from "../steam";
import { useStore } from "../store";
import type { Game } from "../types";

const DUR_SHORT: Record<string, [string, string]> = { C: ["< 10 h", "Pour le finir"], M: ["10-30 h", "Pour le finir"], L: ["30 h +", "Pour le finir"], I: ["Sans fin", "Durée"] };
const shortDate = (s: number) => new Date(s * 1000).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });

type Btn = "play" | "dice" | "fav" | "done" | "store";
interface Achievements { total: number; done: number; recent: { name: string; desc: string; icon: string; unlocked: number }[] }

export function Page() {
  const visible = useStore((s) => s.screen === "page");
  const game = useStore((s) => s.games.find((g) => g.id === s.pageGameId) ?? null);
  const [meta, setMeta] = useState<SteamMeta | null>(null);
  const [zone, setZone] = useState<"btn" | "shot">("btn");
  const [idx, setIdx] = useState(0);
  const [pop, setPop] = useState(0);
  const reader = useStore((s) => s.reader);
  const descRef = useRef<HTMLParagraphElement>(null);
  const readRef = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  const pageDice = useStore((s) => s.pageDice);
  const completion = useStore((s) => s.settings.completion);
  const keys: Btn[] = ["play", ...(pageDice ? ["dice" as const] : []), "fav", ...(completion ? ["done" as const] : []), "store"];
  const [ach, setAch] = useState<Achievements | string | null>(null);
  const steamGame = !!game?.stores.split(",").includes("Steam");
  useEffect(() => {
    setAch(null);
    if (!completion || !steamGame || !game) return;
    let alive = true;
    invoke<Achievements>("achievements", { gameId: game.id }).then((a) => { if (alive) setAch(a); }, (e: unknown) => { if (alive) setAch(String(e)); });
    return () => { alive = false; };
  }, [game?.id, completion, steamGame]);

  useEffect(() => {
    setMeta(null);
    let alive = true;
    if (game?.steamAppId) void getMeta(game.steamAppId).then((m) => { if (alive) setMeta(m); });
    return () => { alive = false; };
  }, [game?.id, game?.steamAppId]);

  useEffect(() => {
    if (visible && game) { setZone("btn"); setIdx(0); focusGame(game, "page"); }
    if (!visible) { setFrameShot(null); setVolumeTarget("home", 600); }
  }, [visible, game?.id]);

  useEffect(() => {
    const el = descRef.current;
    setLong(!!el && el.scrollHeight > el.clientHeight + 2);
  }, [meta, game?.id, visible]);

  const shots = meta?.shots ?? [];
  useEffect(() => {
    if (!visible) return;
    const shot = zone === "shot" ? shots[idx] ?? null : null;
    setFrameShot(shot);
    setVolumeTarget(shot ? "shot" : "page", shot ? 500 : 600);
  }, [visible, zone, idx, meta]);

  const act = (i: number, g: Game) => {
    const { showToast, setFinished } = useStore.getState();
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
        () => showToast(v ? "Ajouté aux favoris" : "Retiré des favoris", v ? "heart" : undefined),
        () => { useStore.getState().setFavorite(g.id, !v); showToast("Impossible d'enregistrer"); },
      );
    }
    if (k === "done") {
      SFX.toggle();
      invoke("set_finished", { gameId: g.id, finished: !g.finished }).then(
        () => { setFinished(g.id, !g.finished); showToast(g.finished ? "Remis en cours" : "Marqué comme fini"); },
        () => showToast("Impossible d'enregistrer"),
      );
    }
    if (k === "store") {
      if (!g.stores.includes("Steam")) { SFX.edge(); return showToast("Pas de page magasin pour ce jeu"); }
      SFX.ok();
      invoke("open_store", { gameId: g.id }).catch(() => showToast("Impossible d'ouvrir la page du magasin"));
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
  const stats: [string, string, boolean][] = [
    [game.playtime >= 3600 ? `${Math.round(game.playtime / 3600)} h` : game.playtime > 0 ? "< 1 h" : knownTime(game) ? "0 h" : "?", game.playtime ? "Jouées" : knownTime(game) ? "Jamais lancé" : "Temps inconnu", true],
    [game.lastPlayed ? shortDate(game.lastPlayed) : game.playtime || !knownTime(game) ? "Inconnue" : "Jamais", "Dernière partie", false],
    ...(dur ? [[dur[0], dur[1], false] as [string, string, boolean]] : []),
    ...(meta?.metacritic ? [[String(meta.metacritic), "Metacritic", false] as [string, string, boolean]] : []),
  ];
  const LABEL: Record<Btn, string> = { play: "Jouer", dice: "Relancer le dé", fav: "Favori", done: game.finished ? "Fini ✓" : "Marquer fini", store: "Magasin" };
  const hover = (z: "btn" | "shot", i: number) => {
    if (currentDevice() === "mouse" && (zone !== z || idx !== i)) { SFX.move(); setZone(z); setIdx(i); }
  };

  return (
    <section id="page" className={`screen${visible ? "" : " off"}`}>
      <div id="pMain">
        <Ident game={game} id="pIdent" />
        {credit && <div id="pCredit">{credit}</div>}
        {game.steamAppId === EGG_APPID ? <EggPitch key={game.id} hours={Math.round(game.playtime / 3600)} /> : <>
          {game.pitch && <div className="label">Pourquoi y jouer</div>}
          {game.pitch && <p id="pWhy">{game.pitch}</p>}
          {(meta?.desc || game.epicDesc) && <p id="pDesc" ref={descRef}>{meta?.desc || game.epicDesc}</p>}
          {long && <span id="pMore" onClick={() => { SFX.ok(); useStore.getState().setReader(true); }}><Glyph a="y" /> Lire la suite</span>}
        </>}
        <div className="facts" id="pFacts"><Facts game={game} where="page" /></div>
        {completion && steamGame && (
          <div id="pAch">
            {ach === null && <span className="achNote">Chargement des succès…</span>}
            {ach === "nokey" && <span className="achNote">Ajoute ta clé Steam (Paramètres › Avancé) pour voir tes succès.</span>}
            {typeof ach === "string" && ach !== "nokey" && <span className="achNote">{ach}</span>}
            {ach && typeof ach === "object" && (<>
              <div className="achHead">
                <b>Succès</b>
                <span>{ach.done} / {ach.total} · {Math.round((ach.done / Math.max(1, ach.total)) * 100)} %</span>
              </div>
              <div className="achBar"><i style={{ width: `${(ach.done / Math.max(1, ach.total)) * 100}%` }} /></div>
              <div className="achIcons">
                {ach.recent.map((r) => r.icon ? <img key={r.name} src={r.icon} alt={r.name} title={`${r.name}${r.desc ? " — " + r.desc : ""}`} /> : null)}
              </div>
            </>)}
          </div>
        )}
        <div id="pActions">
          {keys.map((k, i) => (
            <span key={i} className={`btn cut${zone === "btn" && idx === i ? " sel" : ""}${k === "fav" ? ` heartBtn${game.favorite ? " on" : ""}` : ""}${k === "dice" ? " diceBtn" : ""}`}
              style={k === "store" && !game.stores.includes("Steam") ? { opacity: 0.4 } : undefined}
              onMouseEnter={() => hover("btn", i)} onClick={() => act(i, game)}>
              <span className="gl"><Glyph a="a" /></span>
              {k === "dice" && ICONS.dice}
              {k === "fav" && (
                <span className="heart" key={pop}>
                  {ICONS.heart}
                  {pop > 0 && game.favorite && Array.from({ length: 8 }, (_, k) => <i key={k} style={{ "--k": k } as CSSProperties}>{ICONS.heart}</i>)}
                </span>
              )}
              {LABEL[k]}
            </span>
          ))}
        </div>
      </div>
      <aside id="pStats">
        {stats.map(([v, l, hl]) => (
          <div key={l} className={`stat${hl ? " hl" : ""}`}><b>{v}</b><span>{l}</span></div>
        ))}
      </aside>
      {shots.length > 0 && (
        <div id="pShots">
          <div className="label">Captures</div>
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
            <p>{meta?.desc || game.epicDesc}</p>
          </div>
          <p className="rdHint"><Glyph a="b" /> fermer · haut / bas pour défiler</p>
        </div>
      )}
    </section>
  );
}
