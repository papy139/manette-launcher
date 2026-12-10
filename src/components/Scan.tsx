import { useEffect, useState, type CSSProperties } from "react";
import { getInputScope, onAction, setInputScope, type Action } from "../input";
import { t } from "../i18n";
import { SFX } from "../sfx";

const SCOPE = "scan";
const PIXELS = Array.from({ length: 14 }, (_, i) => ({
  left: `${(i * 37 + 11) % 96}%`,
  delay: `${(i % 7) * 120}ms`,
  hue: i % 3 === 0 ? "#ffd166" : "#7dffb0",
}));

/** Console de "scan" cachée de Spacewar : 5 appuis sur A depuis sa fiche. */
export function Scan({ onClose }: { onClose: () => void }) {
  const [n, setN] = useState(1);
  const lines = [
    "> scan --appid 480",
    t("Banc d'essai Steamworks : confirmé"),
    t("Signature : invalide (attendu)"),
    t("Jeux non déclarés détectés : 0"),
    t("Temps réellement passé sur Spacewar : 0 h"),
  ];

  useEffect(() => {
    const id = setInterval(() => setN((v) => (v >= lines.length ? v : v + 1)), 260);
    return () => clearInterval(id);
  }, [lines.length]);

  useEffect(() => {
    const prev = getInputScope();
    setInputScope(SCOPE);
    const off = onAction((a: Action) => {
      if (a !== "b" && a !== "a") return;
      SFX.back();
      onClose();
    }, SCOPE);
    return () => {
      off();
      setInputScope(prev);
    };
  }, [onClose]);

  const done = n >= lines.length;
  return (
    <div
      id="scan"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          SFX.back();
          onClose();
        }
      }}
    >
      <div className="scBox cut">
        {lines.slice(0, n).map((l, i) => (
          <p key={i} className="scLine">
            {i === 0 ? <span className="scTag">$</span> : <span className="scTag">&gt;</span>} {l.replace(/^> /, "")}
          </p>
        ))}
        {done && <p className="scHint">{t("Appuie sur B pour fermer")}</p>}
      </div>
      {done && (
        <div className="scPix">
          {PIXELS.map((p, i) => (
            <i key={i} style={{ left: p.left, animationDelay: p.delay, background: p.hue } as CSSProperties} />
          ))}
        </div>
      )}
    </div>
  );
}
