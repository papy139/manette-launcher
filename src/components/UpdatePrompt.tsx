import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import { currentDevice, onAction } from "../input";
import { moveInRow } from "../nav";
import { SFX } from "../sfx";
import { useStore } from "../store";
import { loopOn } from "../loop";
import { getLang, t } from "../i18n";
import { Glyph } from "./Glyph";

const highlights = (notes: unknown): string[] => {
  try {
    const j = JSON.parse(String(notes ?? "")) as Record<string, unknown>;
    const list = j[getLang()] ?? j.fr;
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string").slice(0, 3) : [];
  } catch {
    return [];
  }
};

const CHOICES = ["Mettre à jour", "Voir tout", "Plus tard"];

export function UpdatePrompt() {
  const open = useStore((s) => s.updOpen);
  const version = useStore((s) => s.update);
  const notes = highlights(useStore((s) => s.updNotes));
  const [sel, setSel] = useState(0);
  const [pct, setPct] = useState<number | null>(null);
  const latest = useRef({ sel, pct, version });
  latest.current = { sel, pct, version };

  const close = () => useStore.setState({ updOpen: false });
  const run = (i: number) => {
    const { pct, version } = latest.current;
    if (pct !== null || !version) return;
    if (i === 2) {
      SFX.back();
      return close();
    }
    SFX.ok();
    if (i === 1) {
      void invoke("open_release", { version }).catch(() => {});
      return;
    }
    setPct(0);
    const off = listen<number>("update-progress", (e) => setPct(e.payload));
    invoke("install_update").then(
      () => {
        void off.then((f) => f());
        setPct(null);
        close();
      },
      () => {
        void off.then((f) => f());
        setPct(null);
        useStore.getState().showToast(t("Mise à jour impossible pour le moment"));
      },
    );
  };

  const openedAt = useRef(0);
  useEffect(() => {
    if (open) {
      setSel(0);
      openedAt.current = Date.now();
    }
  }, [open]);

  useEffect(
    () =>
      onAction((a) => {
        if (!useStore.getState().updOpen) return;
        const { sel, pct } = latest.current;
        if (pct !== null) return;
        if (a === "b") {
          SFX.back();
          close();
        } else if (a === "left" || a === "right" || a === "up" || a === "down") {
          const n = moveInRow(sel, CHOICES.length, a === "left" || a === "up" ? -1 : 1, loopOn());
          if (n === null) return SFX.edge();
          SFX.move();
          setSel(n);
        } else if (a === "a" && Date.now() - openedAt.current > 700) run(sel);
      }),
    [],
  );

  if (!open || !version) return null;
  return (
    <div
      id="updatePrompt"
      className="upd confirmLayer"
      onClick={(e) => {
        if (e.target === e.currentTarget && latest.current.pct === null) close();
      }}
    >
      <div className="cfBox cut">
        <div className="cfMain">
          <div className="label">{t("Mise à jour disponible")}</div>
          <h2>{t("Version {v}", { v: version })}</h2>
          {notes.length > 0 && (
            <>
              <div className="updNew">{t("Nouveautés")}</div>
              <ul className="updList">
                {[...notes, t("Et bien plus encore…")].map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </>
          )}
          {pct === null ? (
            <div className="cfBtns">
              {CHOICES.map((c, i) => (
                <span
                  key={c}
                  className={`btn cut${i === sel ? " sel" : ""}${i ? " ghost" : ""}`}
                  onMouseEnter={() => {
                    if (currentDevice() === "mouse" && i !== sel) {
                      SFX.move();
                      setSel(i);
                    }
                  }}
                  onClick={() => run(i)}
                >
                  <span className="gl">
                    <Glyph a="a" />
                  </span>
                  {t(c)}
                  {i === 1 ? " ›" : ""}
                </span>
              ))}
            </div>
          ) : (
            <div className="updBar">
              <div className="updTrack">
                <i style={{ width: `${Math.max(4, pct)}%` }} />
              </div>
              <span>{pct < 100 ? t("Téléchargement… {p} %", { p: pct }) : t("Installation, l'app va redémarrer…")}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
