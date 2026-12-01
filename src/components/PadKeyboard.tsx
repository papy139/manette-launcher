import { useEffect, useRef, useState } from "react";
import { getInputScope, onAction, setInputScope } from "../input";
import { moveInRow } from "../nav";
import { SFX } from "../sfx";
import { useStore } from "../store";
import { Glyph } from "./Glyph";
import { t } from "../i18n";

const ROWS = ["1234567890", "azertyuiop", "qsdfghjklm", "wxcvbn-'.!", "⇧⎵⌫✓"];
const LABEL: Record<string, string> = { "⇧": "Maj", "⎵": "Espace", "⌫": "Effacer", "✓": "Valider" };
const SCOPE = "kbd";

export function PadKeyboard() {
  const req = useStore((s) => s.kbd);
  const [value, setValue] = useState("");
  const [r, setR] = useState(1);
  const [c, setC] = useState(0);
  const [caps, setCaps] = useState(false);
  const latest = useRef({ value, r, c, caps, req });
  latest.current = { value, r, c, caps, req };

  useEffect(() => {
    if (!req) return;
    setValue(req.value); setR(1); setC(0); setCaps(!req.value);
    const prev = getInputScope();
    setInputScope(SCOPE);
    return () => setInputScope(prev);
  }, [req]);

  const update = (v: string) => { setValue(v); latest.current.req?.onChange(v); };
  const close = () => { SFX.ok(); useStore.getState().closeKbd(); };
  const type = (k: string) => {
    const { value, caps, req } = latest.current;
    if (!req) return;
    if (k === "✓") return close();
    if (k === "⇧") { SFX.toggle(); return setCaps(!caps); }
    if (k === "⌫") { SFX.back(); return update(value.slice(0, -1)); }
    if (value.length >= req.max) return SFX.edge();
    SFX.tick();
    update(value + (k === "⎵" ? " " : caps ? k.toUpperCase() : k));
    if (caps && k !== "⎵") setCaps(false);
  };

  useEffect(() => onAction((a) => {
    const { r, c } = latest.current;
    if (a === "b") return close();
    if (a === "x") return type("⌫");
    if (a === "y") return type("⎵");
    if (a === "a") return type([...ROWS[r]!][c]!);
    if (a === "left" || a === "right") {
      const n = moveInRow(c, [...ROWS[r]!].length, a === "left" ? -1 : 1);
      if (n === null) return SFX.edge();
      SFX.move();
      return setC(n);
    }
    if (a === "up" || a === "down") {
      const n = moveInRow(r, ROWS.length, a === "up" ? -1 : 1);
      if (n === null) return SFX.edge();
      SFX.move();
      setR(n);
      setC((x) => Math.min(x, [...ROWS[n]!].length - 1));
    }
  }, SCOPE), []);

  if (!req) return null;
  return (
    <div id="padKb">
      <div className="label">{t(req.title)}</div>
      <div className="pkValue">{value}<i className="pkCaret" /></div>
      <div className="srKb">
        {ROWS.map((row, i) => (
          <div key={row} className="srRow">
            {[...row].map((k, j) => (
              <span key={k} className={`srKey${LABEL[k] ? " wide" : ""}${k === "⇧" && caps ? " on" : ""}${r === i && c === j ? " sel" : ""}`}
                onMouseEnter={() => { setR(i); setC(j); }} onClick={() => type(k)}>
                {LABEL[k] ? t(LABEL[k]!) : (caps ? k.toUpperCase() : k)}
              </span>
            ))}
          </div>
        ))}
      </div>
      <p className="srHint"><Glyph a="a" /> {t("taper")} · <Glyph a="x" /> {t("effacer")} · <Glyph a="y" /> {t("espace")} · <Glyph a="b" /> {t("valider")}</p>
    </div>
  );
}
