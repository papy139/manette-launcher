import { useEffect, useState } from "react";

export function Fps() {
  const [txt, setTxt] = useState("…");
  useEffect(() => {
    let raf = 0, frames = 0, worst = 0, last = performance.now(), start = last;
    const loop = (t: number) => {
      frames++;
      worst = Math.max(worst, t - last);
      last = t;
      if (t - start >= 1000) {
        setTxt(`${Math.round((frames * 1000) / (t - start))} i/s · pire image ${Math.round(worst)} ms`);
        frames = 0; worst = 0; start = t;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <div id="fps">{txt}</div>;
}
