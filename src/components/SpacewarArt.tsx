import { useId } from "react";

/** Jaquette maison de Spacewar : les deux vaisseaux de 1962 autour d'une étoile. */
const STARS: [number, number, number][] = [
  [48, 96, 1],
  [132, 152, 1.4],
  [206, 74, 1],
  [331, 118, 1.6],
  [412, 88, 1],
  [522, 142, 1.2],
  [94, 268, 1.2],
  [186, 336, 1],
  [508, 296, 1.4],
  [560, 402, 1],
  [64, 486, 1.6],
  [148, 566, 1],
  [452, 528, 1.2],
  [536, 618, 1],
  [98, 704, 1],
  [212, 768, 1.4],
  [348, 812, 1],
  [470, 742, 1.2],
  [286, 132, 1],
  [392, 232, 1],
  [566, 214, 1],
  [36, 618, 1],
  [254, 288, 1],
  [376, 664, 1],
  [138, 436, 1],
  [498, 452, 1],
  [58, 802, 1.2],
  [418, 356, 1],
  [300, 60, 1],
  [244, 862, 1],
];

export function SpacewarArt() {
  const glow = useId();
  return (
    <svg className="swArt" viewBox="0 0 600 900" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Spacewar!">
      <defs>
        <radialGradient id={glow}>
          <stop offset="0%" stopColor="#fff" stopOpacity=".85" />
          <stop offset="45%" stopColor="#cfe0ff" stopOpacity=".18" />
          <stop offset="100%" stopColor="#cfe0ff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="600" height="900" fill="#05060a" />
      {STARS.map(([x, y, s], i) => (
        <rect key={i} x={x} y={y} width={2 * s} height={2 * s} fill="#dfe7ff" opacity={0.25 + ((i * 7) % 5) * 0.13} />
      ))}
      <circle cx="300" cy="470" r="120" fill={`url(#${glow})`} />
      <circle cx="300" cy="470" r="6" fill="#fff" />
      {/* vaisseau "aiguille" */}
      <g stroke="#e8eeff" strokeWidth="5" fill="none" strokeLinejoin="round">
        <path d="M300 214 L315 268 L285 268 Z" />
        <path d="M300 190 L300 214" />
      </g>
      {/* vaisseau "coin" */}
      <g stroke="#e8eeff" strokeWidth="5" fill="none" strokeLinejoin="round">
        <path d="M168 636 L228 656 L196 704 Z" />
        <path d="M168 636 L150 652" />
      </g>
      {/* torpilles */}
      {[
        [300, 300],
        [300, 336],
        [300, 372],
        [212, 604],
        [236, 592],
        [258, 582],
      ].map(([x, y], i) => (
        <rect key={i} x={x! - 2} y={y! - 2} width="4" height="4" fill="#fff" opacity={0.55 + (i % 3) * 0.15} />
      ))}
      <text x="300" y="800" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="64" fontWeight="700" letterSpacing="2" fill="#f2f4ff">
        SPACEWAR!
      </text>
      <text x="300" y="842" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="17" letterSpacing="6" fill="#8fa4c8">
        STEAMWORKS TEST BED
      </text>
      <text x="300" y="874" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="15" letterSpacing="4" fill="#5b6f92">
        1962 · APPID 480
      </text>
    </svg>
  );
}
