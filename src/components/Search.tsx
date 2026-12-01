import { useEffect, useMemo, useRef, useState } from "react";
import { ICONS } from "../icons";
import { currentDevice, onAction } from "../input";
import { moveInRow } from "../nav";
import { SFX } from "../sfx";
import { useStore } from "../store";
import type { Game } from "../types";
import { GameArt } from "./Cover";
import { Glyph } from "./Glyph";
import { Stores } from "./Stores";
import { t } from "../i18n";

const ROWS = ["1234567890", "AZERTYUIOP", "QSDFGHJKLM", "WXCVBN-'", "⎵⌫"];
const MAX = 10;
const norm = (s: string) => s.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]/g, "");

export function search(games: Game[], q: string): Game[] {
  const n = norm(q);
  if (!n) return [];
  return games
    .filter((g) => g.norm.includes(n))
    .sort((a, b) => Number(b.norm.startsWith(n)) - Number(a.norm.startsWith(n)) || Number(b.installed) - Number(a.installed) || b.playtime - a.playtime)
    .slice(0, MAX);
}

export function Search() {
  const open = useStore((s) => s.search);
  const games = useStore((s) => s.games);
  const [q, setQ] = useState("");
  const [zone, setZone] = useState<"kb" | "res">("kb");
  const [r, setR] = useState(1);
  const [c, setC] = useState(0);
  const [ri, setRi] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const results = useMemo(() => search(games, q), [games, q]);
  const latest = useRef({ q, zone, r, c, ri, results });
  latest.current = { q, zone, r, c, ri, results };

  useEffect(() => {
    if (!open) return;
    setQ(""); setZone("kb"); setR(1); setC(0); setRi(0);
    if (currentDevice() !== "pad") setTimeout(() => field.current?.focus(), 30);
  }, [open]);
  useEffect(() => { setRi(0); }, [q]);

  const type = (k: string) => {
    if (k === "⌫") { SFX.back(); return setQ((v) => v.slice(0, -1)); }
    SFX.tick();
    setQ((v) => (v + (k === "⎵" ? " " : k.toLowerCase())).slice(0, 40));
  };
  const openGame = (g: Game | undefined) => {
    if (!g) return SFX.edge();
    SFX.ok();
    const s = useStore.getState();
    s.setSearch(false);
    s.openPage(g.id, s.screen === "page" ? s.from : s.screen);
  };

  useEffect(() => onAction((a) => {
    if (!useStore.getState().search) return;
    const { zone, r, c, ri, results } = latest.current;
    const typing = document.activeElement === field.current;
    if (a === "x") return type("⌫");
    if (a === "y") return type("⎵");
    if (a === "a") {
      if (zone === "res") return openGame(results[ri]);
      if (typing) return openGame(results[0]);
      return type([...ROWS[r]!][c]!);
    }
    if (zone === "res") {
      if (a === "up") { SFX.rail(); return setZone("kb"); }
      if (a === "left" || a === "right") {
        const n = moveInRow(ri, results.length, a === "left" ? -1 : 1);
        if (n === null) return SFX.edge();
        SFX.move();
        return setRi(n);
      }
      return;
    }
    if (a === "left" || a === "right") {
      if (typing) return;
      const n = moveInRow(c, [...ROWS[r]!].length, a === "left" ? -1 : 1);
      if (n === null) return SFX.edge();
      SFX.move();
      return setC(n);
    }
    if (a === "up" || a === "down") {
      const n = moveInRow(r, ROWS.length, a === "up" ? -1 : 1);
      if (n === null) {
        if (a === "down" && results.length) { SFX.rail(); field.current?.blur(); return setZone("res"); }
        return SFX.edge();
      }
      SFX.move();
      setR(n);
      setC((x) => Math.min(x, [...ROWS[n]!].length - 1));
    }
  }), []);

  if (!open) return null;
  return (
    <div id="search">
      <div className="srBar">
        {ICONS.search}
        <input ref={field} value={q} placeholder={t("Rechercher un jeu")} spellCheck={false} autoComplete="off" maxLength={40}
          onChange={(e) => setQ(e.target.value)} />
        <span className="srCount">{q ? t(results.length > 1 ? "{n} résultats" : "{n} résultat", { n: results.length === MAX ? `${MAX}+` : results.length }) : ""}</span>
      </div>
      <div className="srKb">
        {ROWS.map((row, i) => (
          <div key={row} className="srRow">
            {[...row].map((k, j) => (
              <span key={k} className={`srKey${k === "⎵" ? " wide" : ""}${zone === "kb" && r === i && c === j ? " sel" : ""}`}
                onMouseEnter={() => { if (currentDevice() === "mouse") { setZone("kb"); setR(i); setC(j); } }}
                onClick={() => type(k)}>
                {k === "⎵" ? t("Espace") : k === "⌫" ? t("Effacer") : k}
              </span>
            ))}
          </div>
        ))}
      </div>
      <div className="srRes">
        {results.map((g, i) => (
          <div key={g.id} className={`card${zone === "res" && ri === i ? " focus" : ""}`}
            onMouseEnter={() => { if (currentDevice() === "mouse") { setZone("res"); setRi(i); } }}
            onClick={() => openGame(g)}>
            <GameArt game={g} kind="library_capsule" cors />
            <Stores game={g} />
          </div>
        ))}
        {q && !results.length && <p className="srNone">{t("Aucun jeu ne correspond à « {q} »", { q })}</p>}
      </div>
      <p className="srHint"><Glyph a="a" /> {t("taper")} · <Glyph a="x" /> {t("effacer")} · <Glyph a="y" /> {t("espace")} · <Glyph a="b" /> {t("fermer")}</p>
    </div>
  );
}
