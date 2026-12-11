import { useEffect, useMemo, useRef, useState } from "react";
import { ICONS } from "../icons";
import { currentDevice, onAction } from "../input";
import { moveInRow } from "../nav";
import { SFX } from "../sfx";
import { useStore } from "../store";
import { search } from "../rails";
import type { Game } from "../types";
import { GameArt } from "./Cover";
import { Glyph } from "./Glyph";
import { alignedKey, keyRows } from "./PadKeyboard";
import { Stores } from "./Stores";
import { t } from "../i18n";

const rows = () => [...keyRows(), "⎵⌫"];
const MAX = 10;
export function Search() {
  const open = useStore((s) => s.search);
  const back = useStore((s) => s.searchBack);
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
    const returning = useStore.getState().searchBack;
    if (!returning) {
      setQ("");
      setZone("kb");
      setR(1);
      setC(0);
      setRi(0);
    }
    if (currentDevice() !== "pad" && (!returning || latest.current.zone === "kb")) setTimeout(() => field.current?.focus(), 30);
  }, [open]);
  useEffect(() => {
    setRi(0);
  }, [q]);
  useEffect(() => {
    setRi((i) => Math.min(i, Math.max(0, results.length - 1)));
  }, [results.length]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.length !== 1 || e.ctrlKey || e.altKey || e.metaKey || document.activeElement === field.current) return;
      e.stopPropagation();
      field.current?.focus();
    };
    addEventListener("keydown", onKey, true);
    return () => removeEventListener("keydown", onKey, true);
  }, [open]);

  const type = (k: string) => {
    if (k === "⌫") {
      SFX.back();
      return setQ((v) => v.slice(0, -1));
    }
    SFX.tick();
    setQ((v) => (v + (k === "⎵" ? " " : k.toLowerCase())).slice(0, 40));
  };
  const openGame = (g: Game | undefined) => {
    if (!g) return SFX.edge();
    SFX.ok();
    const s = useStore.getState();
    s.setSearch(false);
    s.openPage(g.id, s.screen === "page" ? s.from : s.screen);
    useStore.setState({ searchBack: true });
  };

  useEffect(
    () =>
      onAction((a) => {
        if (!useStore.getState().search) return;
        const { zone, r, c, ri, results } = latest.current;
        const typing = document.activeElement === field.current && currentDevice() !== "pad";
        if (a === "x") return type("⌫");
        if (a === "y") return type("⎵");
        if (a === "a") {
          if (zone === "res") return openGame(results[Math.min(ri, results.length - 1)]);
          if (typing) return openGame(results[0]);
          return type([...rows()[r]!][c]!);
        }
        if (zone === "res") {
          if (a === "up") {
            SFX.rail();
            return setZone("kb");
          }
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
          const n = moveInRow(c, [...rows()[r]!].length, a === "left" ? -1 : 1);
          if (n === null) return SFX.edge();
          SFX.move();
          return setC(n);
        }
        if (a === "up" || a === "down") {
          const n = moveInRow(r, rows().length, a === "up" ? -1 : 1);
          if (n === null) {
            if (a === "down" && results.length) {
              SFX.rail();
              field.current?.blur();
              return setZone("res");
            }
            return SFX.edge();
          }
          SFX.move();
          setR(n);
          setC(alignedKey("#search", r, n, c));
        }
      }),
    [],
  );

  if (!open) return null;
  return (
    <div id="search" className={back ? "back" : undefined}>
      <div className="srBar">
        {ICONS.search}
        <input
          ref={field}
          value={q}
          placeholder={t("Rechercher un jeu")}
          spellCheck={false}
          autoComplete="off"
          maxLength={40}
          onChange={(e) => setQ(e.target.value)}
        />
        <span className="srCount">
          {q ? t(results.length > 1 ? "{n} résultats" : "{n} résultat", { n: results.length === MAX ? `${MAX}+` : results.length }) : ""}
        </span>
      </div>
      <div className="srKb">
        {rows().map((row, i) => (
          <div key={row} className="srRow">
            {[...row].map((k, j) => (
              <span
                key={k}
                className={`srKey${k === "⎵" ? " wide" : k === "⌫" ? " txt" : ""}${zone === "kb" && r === i && c === j ? " sel" : ""}`}
                onMouseEnter={() => {
                  if (currentDevice() === "mouse") {
                    setZone("kb");
                    setR(i);
                    setC(j);
                  }
                }}
                onClick={() => type(k)}
              >
                {k === "⎵" ? t("Espace") : k === "⌫" ? t("Effacer") : k}
              </span>
            ))}
          </div>
        ))}
      </div>
      <div className="srRes">
        {results.map((g, i) => (
          <div
            key={g.id}
            className={`card${zone === "res" && ri === i ? " focus" : ""}`}
            onMouseEnter={() => {
              if (currentDevice() === "mouse") {
                setZone("res");
                setRi(i);
              }
            }}
            onClick={() => openGame(g)}
          >
            <GameArt game={g} kind="library_capsule" />
            <Stores game={g} />
          </div>
        ))}
        {q && !results.length && <p className="srNone">{t("Aucun jeu ne correspond à « {q} »", { q: q.slice(0, 40) })}</p>}
      </div>
      <p className="srHint">
        <Glyph a="a" /> {t("taper")} · <Glyph a="x" /> {t("effacer")} · <Glyph a="y" /> {t("espace")} · <Glyph a="b" /> {t("fermer")}
      </p>
    </div>
  );
}
