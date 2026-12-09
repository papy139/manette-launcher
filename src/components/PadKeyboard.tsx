import { useEffect, useRef, useState } from "react";
import { getInputScope, onAction, setInputScope } from "../input";
import { moveInRow } from "../nav";
import { SFX } from "../sfx";
import { useStore } from "../store";
import { Glyph } from "./Glyph";
import { getLang, t } from "../i18n";

export const keyRows = (): string[] =>
  getLang() === "en" ? ["1234567890", "QWERTYUIOP", "ASDFGHJKL'", "ZXCVBNM-"] : ["1234567890", "AZERTYUIOP", "QSDFGHJKLM", "WXCVBN-'"];
const rows = () => {
  const r = keyRows();
  return [...r.slice(0, 3), r[3] + ".:", "⇧⎵⌫✓"];
};
export const alignedKey = (root: string, from: number, to: number, col: number): number => {
  const rs = document.querySelectorAll(`${root} .srRow`);
  const keys = [...(rs[to]?.children ?? [])];
  const space = keys.findIndex((k) => k.classList.contains("wide"));
  if (to > from && to === rs.length - 1 && space >= 0) return space;
  const mid = (el?: Element) => {
    const b = el?.getBoundingClientRect();
    return b ? b.left + b.width / 2 : 0;
  };
  const x = mid(rs[from]?.children[col]);
  return keys.reduce((best, k, i) => (Math.abs(mid(k) - x) < Math.abs(mid(keys[best]) - x) ? i : best), 0);
};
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
    setValue(req.value);
    setR(1);
    setC(0);
    setCaps(!req.value);
    const prev = getInputScope();
    setInputScope(SCOPE);
    return () => {
      if (getInputScope() === SCOPE) setInputScope(prev);
    };
  }, [req]);

  const update = (v: string) => {
    setValue(v);
    latest.current.req?.onChange(v);
  };
  const close = () => {
    SFX.ok();
    latest.current.req?.onDone?.(latest.current.value);
    useStore.getState().closeKbd();
  };
  const type = (k: string) => {
    const { value, caps, req } = latest.current;
    if (!req) return;
    if (k === "✓") return close();
    if (k === "⇧") {
      SFX.toggle();
      return setCaps(!caps);
    }
    if (k === "⌫") {
      SFX.back();
      return update(value.slice(0, -1));
    }
    if (value.length >= req.max) return SFX.edge();
    SFX.tick();
    update(value + (k === "⎵" ? " " : caps ? k : k.toLowerCase()));
    if (caps && k !== "⎵") setCaps(false);
  };

  useEffect(() => {
    if (!req) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.key === "Backspace") type("⌫");
      else if (e.key === "Enter" || e.key === "Escape") close();
      else if (e.key.length === 1) {
        const { value, req } = latest.current;
        if (!req || value.length >= req.max) SFX.edge();
        else {
          SFX.tick();
          update(value + e.key);
        }
      } else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    addEventListener("keydown", onKey, true);
    return () => removeEventListener("keydown", onKey, true);
  }, [req]);

  useEffect(
    () =>
      onAction((a) => {
        const { r, c } = latest.current;
        if (a === "b") return close();
        if (a === "x") return type("⌫");
        if (a === "y") return type("⎵");
        if (a === "a") return type([...rows()[r]!][c]!);
        if (a === "left" || a === "right") {
          const n = moveInRow(c, [...rows()[r]!].length, a === "left" ? -1 : 1);
          if (n === null) return SFX.edge();
          SFX.move();
          return setC(n);
        }
        if (a === "up" || a === "down") {
          const n = moveInRow(r, rows().length, a === "up" ? -1 : 1);
          if (n === null) return SFX.edge();
          SFX.move();
          setR(n);
          setC(alignedKey("#padKb", r, n, c));
        }
      }, SCOPE),
    [],
  );

  if (!req) return null;
  return (
    <div id="padKb">
      <div className="label">{t(req.title)}</div>
      <div className="srBar">
        <span
          className="pkText"
          ref={(el) => {
            if (el) el.scrollLeft = el.scrollWidth;
          }}
        >
          {value}
          <i className="pkCaret" />
        </span>
      </div>
      <div className="srKb">
        {rows().map((row, i) => (
          <div key={row} className="srRow">
            {[...row].map((k, j) => (
              <span
                key={k}
                className={`srKey${k === "⎵" ? " wide" : ""}${k === "⇧" && caps ? " on" : ""}${r === i && c === j ? " sel" : ""}`}
                onMouseEnter={() => {
                  setR(i);
                  setC(j);
                }}
                onClick={() => type(k)}
              >
                {LABEL[k] ? t(LABEL[k]!) : caps ? k : k.toLowerCase()}
              </span>
            ))}
          </div>
        ))}
      </div>
      <p className="srHint">
        <Glyph a="a" /> {t("taper")} · <Glyph a="x" /> {t("effacer")} · <Glyph a="y" /> {t("espace")} · <Glyph a="b" /> {t("valider")}
      </p>
    </div>
  );
}
