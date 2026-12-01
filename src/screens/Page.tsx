/**
 * Fiche d'un jeu : logo, « Pourquoi y jouer » (ton accroche), description Steam, infos, boutons ;
 * à droite le cadre 16:9 (bande-annonce, puis les captures) et les chiffres ; en bas les captures.
 * Référence : maquettes/v3.html et docs/DA.md (« Fiche »).
 */
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { focusGame } from "../ambience";
import { Glyph } from "../components/Glyph";
import { Ident } from "../components/Ident";
import { press } from "../feedback";
import { Facts } from "../icons";
import { currentDevice, onAction, type Action } from "../input";
import { launchGame } from "../launch";
import { setFrameShot, setVolumeTarget } from "../media";
import { moveInRow } from "../nav";
import { SFX } from "../sfx";
import { getMeta, type SteamMeta } from "../steam";
import { useStore } from "../store";
import type { Game } from "../types";

const DUR_SHORT: Record<string, [string, string]> = { C: ["< 10 h", "Pour le finir"], M: ["10-30 h", "Pour le finir"], L: ["30 h +", "Pour le finir"], I: ["Sans fin", "Durée"] };
const shortDate = (s: number) => new Date(s * 1000).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });

export function Page() {
  const visible = useStore((s) => s.screen === "page");
  const game = useStore((s) => s.games.find((g) => g.id === s.pageGameId) ?? null);
  const [meta, setMeta] = useState<SteamMeta | null>(null);
  const [zone, setZone] = useState<"btn" | "shot">("btn");
  const [idx, setIdx] = useState(0);

  // Infos Steam : la fiche s'affiche tout de suite, puis se complète (ou reste sans, hors ligne).
  useEffect(() => {
    setMeta(null);
    let alive = true;
    if (game?.steamAppId) void getMeta(game.steamAppId).then((m) => { if (alive) setMeta(m); });
    return () => { alive = false; };
  }, [game?.id, game?.steamAppId]);

  // Ouverture : sélection sur « Jouer », bande-annonce tout de suite, son à 85 %.
  useEffect(() => {
    if (visible && game) { setZone("btn"); setIdx(0); focusGame(game, "page"); }
    if (!visible) { setFrameShot(null); setVolumeTarget("home", 600); }
  }, [visible, game?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Une capture sélectionnée s'affiche dans le cadre ; le son baisse à 20 % mais continue.
  const shots = meta?.shots ?? [];
  useEffect(() => {
    if (!visible) return;
    const shot = zone === "shot" ? shots[idx] ?? null : null;
    setFrameShot(shot);
    setVolumeTarget(shot ? "shot" : "page", shot ? 500 : 600);
  }, [visible, zone, idx, meta]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = (i: number, g: Game) => {
    const { showToast, setFinished } = useStore.getState();
    press(document.querySelectorAll("#pActions .btn")[i]);
    if (i === 0) { SFX.ok(); launchGame(g); }
    if (i === 1) {
      SFX.toggle();
      invoke("set_finished", { gameId: g.id, finished: !g.finished }).then(
        () => { setFinished(g.id, !g.finished); showToast(g.finished ? "Remis en cours" : "Marqué comme fini"); },
        () => showToast("Impossible d'enregistrer"),
      );
    }
    if (i === 2) {
      if (!g.stores.includes("Steam")) { SFX.edge(); return showToast("Pas de page magasin pour ce jeu"); }
      SFX.ok();
      invoke("open_store", { gameId: g.id }).catch(() => showToast("Impossible d'ouvrir la page du magasin"));
    }
  };

  const latest = useRef({ zone, idx, shots, game });
  latest.current = { zone, idx, shots, game };
  useEffect(() => onAction((a: Action) => {
    const s = useStore.getState();
    if (s.screen !== "page" || s.qmOpen) return;
    const { zone, idx, shots, game } = latest.current;
    if (!game) return;
    if (a === "left" || a === "right") {
      const n = moveInRow(idx, zone === "btn" ? 3 : shots.length, a === "left" ? -1 : 1);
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
  const credit = [meta?.dev.split(",")[0]?.trim(), year].filter(Boolean).join(" · "); // le premier studio seulement
  const dur = game.duration ? DUR_SHORT[game.duration] : undefined;
  const stats: [string, string, boolean][] = [
    [game.playtime >= 3600 ? `${Math.round(game.playtime / 3600)} h` : game.playtime > 0 ? "< 1 h" : "0 h", game.playtime ? "Jouées" : "Jamais lancé", true],
    [game.lastPlayed ? shortDate(game.lastPlayed) : game.playtime ? "Inconnue" : "Jamais", "Dernière partie", false],
    ...(dur ? [[dur[0], dur[1], false] as [string, string, boolean]] : []),
    ...(meta?.metacritic ? [[String(meta.metacritic), "Metacritic", false] as [string, string, boolean]] : []),
  ];
  const labels = ["Jouer", game.finished ? "Fini ✓" : "Marquer fini", "Page du magasin"];
  const hover = (z: "btn" | "shot", i: number) => {
    if (currentDevice() === "mouse" && (zone !== z || idx !== i)) { SFX.move(); setZone(z); setIdx(i); }
  };

  return (
    <section id="page" className={`screen${visible ? "" : " off"}`}>
      <div id="pMain">
        <Ident game={game} id="pIdent" />
        {credit && <div id="pCredit">{credit}</div>}
        {game.pitch && <div className="label">Pourquoi y jouer</div>}
        {game.pitch && <p id="pWhy">{game.pitch}</p>}
        {meta?.desc && <p id="pDesc">{meta.desc}</p>}
        <div className="facts" id="pFacts"><Facts game={game} where="page" /></div>
        <div id="pActions">
          {labels.map((label, i) => (
            <span key={i} className={`btn cut${zone === "btn" && idx === i ? " sel" : ""}`}
              style={i === 2 && !game.stores.includes("Steam") ? { opacity: 0.4 } : undefined}
              onMouseEnter={() => hover("btn", i)} onClick={() => act(i, game)}>
              <span className="gl"><Glyph a="a" /></span>{label}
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
    </section>
  );
}
