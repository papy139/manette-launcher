import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { holdFx } from "../fx";
import { onAction } from "../input";
import { SFX } from "../sfx";
import type { Game } from "../types";
import { GameArt } from "./Cover";
import { Stores } from "./Stores";
import { locale, t } from "../i18n";

const SPIN_MS = 8200;

export function Roulette({ strip, win, total, onDone }: { strip: Game[]; win: number; total: number; onDone: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const target = useRef(0);
  const [won, setWon] = useState(false);
  const wonRef = useRef(false);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useLayoutEffect(() => {
    const el = track.current!, bx = box.current!;
    const cards = el.children as HTMLCollectionOf<HTMLElement>;
    el.style.transition = "none";
    el.style.transform = "translateX(0px)";
    const step = cards[1]!.offsetLeft - cards[0]!.offsetLeft, w = cards[0]!.offsetWidth;
    target.current = bx.clientWidth / 2 - (cards[win]!.offsetLeft + w / 2) + (Math.random() - 0.5) * w * 0.7;
    holdFx(SPIN_MS + 2500);
    let last = 0, raf = 0, started = false;
    const start = () => {
      if (started) return;
      started = true;
      void el.offsetWidth;
      el.style.transition = `transform ${SPIN_MS}ms cubic-bezier(.4, .02, .12, 1)`;
      el.style.transform = `translateX(${target.current}px)`;
      raf = requestAnimationFrame(loop);
    };
    const imgs = [...el.querySelectorAll("img")];
    void Promise.all(imgs.map((i) => i.decode().catch(() => {}))).then(start);
    const wait = window.setTimeout(start, 700);
    const loop = () => {
      const x = new DOMMatrix(getComputedStyle(el).transform).m41;
      const idx = Math.floor((bx.clientWidth / 2 - x) / step);
      if (idx !== last) { last = idx; SFX.tick(); }
      raf = requestAnimationFrame(loop);
    };
    let t = 0;
    const end = () => {
      cancelAnimationFrame(raf);
      wonRef.current = true;
      setWon(true);
      SFX.win();
      t = window.setTimeout(() => doneRef.current(), 1300);
    };
    el.addEventListener("transitionend", end, { once: true });
    return () => { started = true; cancelAnimationFrame(raf); clearTimeout(t); clearTimeout(wait); el.removeEventListener("transitionend", end); };
  }, [win]);

  useEffect(() => onAction((a) => {
    if (a !== "a" && a !== "b") return;
    if (wonRef.current) return doneRef.current();
    const el = track.current!;
    el.style.transition = "transform 280ms cubic-bezier(.2, 0, 0, 1)";
    el.style.transform = `translateX(${target.current + 0.01}px)`;
  }), []);

  return createPortal(
    <div id="roulette" className={won ? "won" : ""} onClick={() => { if (wonRef.current) doneRef.current(); }}>
      <div className="rlHead">{won ? t("Le dé a choisi") : t("Le dé cherche parmi {n} jeux…", { n: total.toLocaleString(locale()) })}</div>
      <div className="rlBox" ref={box}>
        <div className="rlTrack" ref={track}>
          {strip.map((g, i) => (
            <div key={i} className={`card rlCard${won && i === win ? " win" : ""}`}>
              <GameArt game={g} kind="library_capsule" />
              {won && i === win && <Stores game={g} />}
            </div>
          ))}
        </div>
        <i className="rlMark" />
      </div>
      <div className="rlName">{won ? strip[win]!.name : " "}</div>
    </div>,
    document.body,
  );
}
