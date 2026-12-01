import { useEffect, useRef, useState } from "react";
import { currentDevice, onAction } from "../input";
import { moveInRow } from "../nav";
import { SFX, SFX_PACKS } from "../sfx";
import { useStore, type FontKind, type Settings } from "../store";
import { Glyph } from "./Glyph";
import { SPLASHES } from "./Splash";

export const FONTS: Record<FontKind, { label: string; display: string; text: string }> = {
  neon: { label: "Néon", display: "'Unbounded', sans-serif", text: "'Chakra Petch', sans-serif" },
  sport: { label: "Sport", display: "Bahnschrift, 'Segoe UI', sans-serif", text: "Bahnschrift, 'Segoe UI', sans-serif" },
  systeme: { label: "Windows", display: "'Segoe UI Variable Display', 'Segoe UI', sans-serif", text: "'Segoe UI Variable Text', 'Segoe UI', sans-serif" },
  terminal: { label: "Terminal", display: "Consolas, monospace", text: "Consolas, monospace" },
};

type Opt = { v: Settings[keyof Settings]; label: string };
interface Row { k: keyof Settings; label: string; opts?: Opt[] }
const ROWS: Row[] = [
  { k: "splash", label: "Effet de lancement", opts: SPLASHES.map((s) => ({ v: s.k, label: s.label })) },
  { k: "splashText", label: "Texte au lancement" },
  { k: "sfxPack", label: "Sons de navigation", opts: Object.entries(SFX_PACKS).map(([v, p]) => ({ v, label: p.label })) },
  { k: "font", label: "Police", opts: Object.entries(FONTS).map(([v, f]) => ({ v, label: f.label })) },
  { k: "clock24", label: "Heure", opts: [{ v: true, label: "24 h" }, { v: false, label: "12 h" }] },
];

export function Customize() {
  const settings = useStore((s) => s.settings);
  const [sel, setSel] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const selRef = useRef(sel);
  selRef.current = sel;

  useEffect(() => { if (ROWS[sel]!.k !== "splashText") field.current?.blur(); }, [sel]);

  const cycle = (i: number, dir: -1 | 1) => {
    const row = ROWS[i]!;
    if (!row.opts) { SFX.ok(); field.current?.focus(); return; }
    const s = useStore.getState();
    const cur = row.opts.findIndex((o) => o.v === s.settings[row.k]);
    const next = row.opts[(cur + dir + row.opts.length) % row.opts.length]!.v;
    if (row.k === "splash") s.setSplash(next as Settings["splash"]);
    else s.setOpt({ [row.k]: next });
    row.k === "sfxPack" ? SFX.ok() : SFX.toggle();
  };

  useEffect(() => onAction((a) => {
    const s = useStore.getState();
    if (!s.qmOpen || s.qmSub !== "custom") return;
    const cur = selRef.current;
    if (a === "up" || a === "down") {
      const n = moveInRow(cur, ROWS.length, a === "up" ? -1 : 1);
      if (n === null) return SFX.edge();
      SFX.move();
      setSel(n);
    } else if ((a === "left" || a === "right") && ROWS[cur]!.opts) {
      cycle(cur, a === "left" ? -1 : 1);
    } else if (a === "a") {
      if (!ROWS[cur]!.opts && document.activeElement === field.current) { SFX.ok(); field.current?.blur(); return; }
      cycle(cur, 1);
    }
  }), []);

  return (
    <div id="custom">
      {ROWS.map((row, i) => (
        <div key={row.k} className={`qi${i === sel ? " sel" : ""}`}
          onMouseEnter={() => { if (currentDevice() === "mouse" && sel !== i) { SFX.move(); setSel(i); } }}
          onClick={() => { setSel(i); cycle(i, 1); }}>
          <span>{row.label}</span>
          <span className="val">
            {row.opts ? (
              <span className="txt">‹ {row.opts.find((o) => o.v === settings[row.k])?.label} ›</span>
            ) : (
              <input ref={field} id="textField" type="text" spellCheck={false} autoComplete="off" maxLength={24}
                value={settings.splashText} placeholder="Manette Launcher" onFocus={() => setSel(i)}
                onChange={(e) => useStore.getState().setOpt({ splashText: e.target.value })} />
            )}
          </span>
        </div>
      ))}
      <p className="qmText dim"><Glyph a="a" /> ou ‹ › pour changer · <Glyph a="b" /> pour revenir</p>
    </div>
  );
}
