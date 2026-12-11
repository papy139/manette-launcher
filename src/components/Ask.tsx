import { useEffect, useRef, useState } from "react";
import { currentDevice, getInputScope, onAction, setInputScope } from "../input";
import { loopOn } from "../loop";
import { moveInRow } from "../nav";
import { SFX } from "../sfx";
import { Glyph } from "./Glyph";
import { t } from "../i18n";

type Req = { title: string; text: string; yes: string; onYes: () => void };
let show: (r: Req | null) => void = () => {};
export const ask = (r: Req): void => show(r);
const SCOPE = "ask";

export function Ask() {
  const [req, setReq] = useState<Req | null>(null);
  const [sel, setSel] = useState(1);
  show = setReq;
  const latest = useRef({ req, sel });
  const pending = useRef<(() => void) | null>(null);
  latest.current = { req, sel };

  const done = (yes: boolean) => {
    const r = latest.current.req;
    setReq(null);
    if (!yes || !r) return SFX.back();
    SFX.ok();
    pending.current = r.onYes;
  };

  useEffect(() => {
    if (!req) return;
    setSel(1);
    const prev = getInputScope();
    setInputScope(SCOPE);
    const off = onAction((a) => {
      if (a === "b") return done(false);
      if (a === "a") return done(latest.current.sel === 0);
      if (a === "left" || a === "right" || a === "up" || a === "down") {
        const n = moveInRow(latest.current.sel, 2, a === "left" || a === "up" ? -1 : 1, loopOn());
        if (n === null) return SFX.edge();
        SFX.move();
        setSel(n);
      }
    }, SCOPE);
    return () => {
      off();
      setInputScope(prev);
      const p = pending.current;
      pending.current = null;
      p?.();
    };
  }, [req]);

  if (!req) return null;
  return (
    <div
      id="ask"
      className="confirmLayer"
      onClick={(e) => {
        if (e.target === e.currentTarget) done(false);
      }}
    >
      <div className="cfBox cut">
        <div className="cfMain">
          <div className="label">{req.title}</div>
          <h2>{req.text}</h2>
          <div className="cfBtns">
            {[req.yes, t("Annuler")].map((l, i) => (
              <span
                key={i}
                className={`btn cut${i === sel ? " sel" : ""}${i ? " ghost" : ""}`}
                onMouseEnter={() => {
                  if (currentDevice() === "mouse" && i !== sel) {
                    SFX.move();
                    setSel(i);
                  }
                }}
                onClick={() => done(i === 0)}
              >
                <span className="gl">
                  <Glyph a="a" />
                </span>
                {l}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
