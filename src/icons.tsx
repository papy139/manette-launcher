import type { CSSProperties, JSX } from "react";
import { LABELS, LOGOS } from "./components/Stores";
import { genreLabel, isAdult, knownTime, padLevel } from "./rails";
import { t } from "./i18n";
import type { Game } from "./types";

export const ICONS = {
  pad: (
    <svg viewBox="0 0 24 24">
      <path d="M7 7h10a4.5 4.5 0 0 1 4.4 3.6l.9 4.6a2.6 2.6 0 0 1-4.6 2.1L16 15H8l-1.7 2.3a2.6 2.6 0 0 1-4.6-2.1l.9-4.6A4.5 4.5 0 0 1 7 7Z" />
      <path d="M7.5 9.8v3.4M5.8 11.5h3.4M15.5 10.5h.01M17.5 12.5h.01" />
    </svg>
  ),
  genre: (
    <svg viewBox="0 0 24 24">
      <path d="M12 4l8 8-8 8-8-8z" />
    </svg>
  ),
  flag: (
    <svg viewBox="0 0 24 24">
      <path d="M5 21V4h11l-2 4 2 4H5" />
    </svg>
  ),
  inf: (
    <svg viewBox="0 0 24 24">
      <path d="M12 12c-2-2.7-3.6-4-5.5-4a4 4 0 0 0 0 8c1.9 0 3.5-1.3 5.5-4Zm0 0c2 2.7 3.6 4 5.5 4a4 4 0 0 0 0-8c-1.9 0-3.5 1.3-5.5 4Z" />
    </svg>
  ),
  solo: (
    <svg viewBox="0 0 24 24">
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 20a7 7 0 0 1 14 0" />
    </svg>
  ),
  duo: (
    <svg viewBox="0 0 24 24">
      <circle cx="8.5" cy="8.5" r="3" />
      <circle cx="16.5" cy="9.5" r="2.5" />
      <path d="M2.5 20a6 6 0 0 1 12 0M14.5 14.6a5 5 0 0 1 7 4.4" />
    </svg>
  ),
  online: (
    <svg viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3Z" />
    </svg>
  ),
  versus: (
    <svg viewBox="0 0 24 24">
      <path d="M5 5l8 8M19 5l-8 8M9 15l-4 4M15 15l4 4M6.5 12.5l5 5M17.5 12.5l-5 5" />
    </svg>
  ),
  clock: (
    <svg viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.2 2" />
    </svg>
  ),
  check: (
    <svg viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="9" />
      <path className="draw" d="M8 12.4l2.8 2.8L16.2 9.6" />
    </svg>
  ),
  down: (
    <svg viewBox="0 0 24 24">
      <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14" />
    </svg>
  ),
  dice: (
    <svg viewBox="0 0 24 24">
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <path d="M8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01" />
    </svg>
  ),
  music: (
    <svg viewBox="0 0 24 24">
      <path d="M9 18V5l11-2v13" />
      <circle cx="6" cy="18" r="3" />
      <circle cx="17" cy="16" r="3" />
    </svg>
  ),
  click: (
    <svg viewBox="0 0 24 24">
      <path d="M4 10h3l5-4v12l-5-4H4zM16 9.5a3.5 3.5 0 0 1 0 5" />
    </svg>
  ),
  spark: (
    <svg viewBox="0 0 24 24">
      <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6" />
    </svg>
  ),
  vol: (
    <svg viewBox="0 0 24 24">
      <path d="M3 9h4l5-4v14l-5-4H3zM15.5 8.5a5 5 0 0 1 0 7M18.4 5.6a9 9 0 0 1 0 12.8" />
    </svg>
  ),
  mute: (
    <svg viewBox="0 0 24 24">
      <path d="M3 9h4l5-4v14l-5-4H3zM16 9.5l5 5M21 9.5l-5 5" />
    </svg>
  ),
  full: (
    <svg viewBox="0 0 24 24">
      <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />
    </svg>
  ),
  play: (
    <svg viewBox="0 0 24 24">
      <rect x="3" y="4" width="18" height="16" rx="1" />
      <path d="M10 9v6l5-3z" />
    </svg>
  ),
  photo: (
    <svg viewBox="0 0 24 24">
      <path d="M4 8h3l1.5-2.5h7L17 8h3v11H4z" />
      <circle cx="12" cy="13" r="3.2" />
      <path d="M19 3v4M17 5h4" />
    </svg>
  ),
  font: (
    <svg viewBox="0 0 24 24">
      <path d="M5 6V4h14v2M12 4v16M9 20h6" />
    </svg>
  ),
  brush: (
    <svg viewBox="0 0 24 24">
      <path d="M14.5 4.5l5 5L11 18l-5-5zM6 13l-2.5 7 7-2.5" />
    </svg>
  ),
  sort: (
    <svg viewBox="0 0 24 24">
      <path d="M4 6h10M4 12h7M4 18h4M17 5v14m-3-3 3 3 3-3" />
    </svg>
  ),
  heart: (
    <svg viewBox="0 0 24 24">
      <path d="M12 20.5s-7.8-4.7-9.3-9.6C1.6 7.4 3.9 4 7.4 4c2 0 3.6 1.1 4.6 2.7C13 5.1 14.6 4 16.6 4c3.5 0 5.8 3.4 4.7 6.9-1.5 4.9-9.3 9.6-9.3 9.6Z" />
    </svg>
  ),
  search: (
    <svg viewBox="0 0 24 24">
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M15.5 15.5 21 21" />
    </svg>
  ),
  tag: (
    <svg viewBox="0 0 24 24">
      <path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7l8.6 8.6a1 1 0 0 1 0 1.4l-7 7a1 1 0 0 1-1.4 0z" />
      <circle cx="8" cy="8" r="1.4" />
    </svg>
  ),
  key: (
    <svg viewBox="0 0 24 24">
      <circle cx="8" cy="15" r="4" />
      <path d="M10.8 12.2 20 3M16 7l3 3M14 9l2 2" />
    </svg>
  ),
} satisfies Record<string, JSX.Element>;
export type IconName = keyof typeof ICONS;

const PAD_LABEL = ["Plutôt clavier-souris", "Jouable à la manette", "Jouable à la manette", "Mieux à la manette"];
const DURATION: Record<string, [IconName, string]> = { C: ["flag", "<10h"], M: ["flag", "10-30h"], L: ["flag", "30h+"] };
const MODES: Record<string, [IconName, string]> = {
  S: ["solo", "Solo"],
  L: ["duo", "Coop canapé"],
  O: ["online", "Coop"],
  P: ["versus", "Versus canapé"],
  V: ["versus", "Versus en ligne"],
};

function playedLabel(seconds: number, known = true): string {
  if (seconds <= 0) return t(known ? "Jamais lancé" : "Temps inconnu");
  return seconds < 3600 ? t("Moins d'1 h jouée") : t("{n} h jouées", { n: Math.round(seconds / 3600) });
}

export function sizeLabel(bytes: number): string {
  const go = bytes / 1024 ** 3;
  if (go >= 100) return `${Math.round(go)} ${t("Go")}`;
  if (go >= 1) return `${go.toFixed(1).replace(/\.0$/, "").replace(".", t(","))} ${t("Go")}`;
  return `${Math.max(1, Math.round(bytes / 1024 ** 2))} ${t("Mo")}`;
}

export function Facts({ game: g, where }: { game: Game; where: "home" | "lib" | "page" }) {
  const size = where !== "page" ? (g.size ?? null) : null;
  const est = where !== "page" && !size && !g.installed && g.estSize ? `~${sizeLabel(g.estSize)}` : null;
  const pad = padLevel(g);
  const f: [string, JSX.Element, string][] = [];
  const icon = (cls: string, name: IconName, label: string) => f.push([cls, ICONS[name], label]);
  if (isAdult(g) && where !== "lib") f.push(["nsfw", <></>, "18"]);
  if (pad !== null) icon(pad >= 3 ? "hl" : pad === 0 ? "dim" : "", "pad", t(PAD_LABEL[pad] ?? ""));
  if (g.genre) icon("", "tag", genreLabel(g.genre));
  const dur = g.duration ? DURATION[g.duration] : undefined;
  if (where !== "page" && dur) icon("", dur[0], `${g.durGuess ? "~" : ""}${t(dur[1])}`);
  for (const m of g.modes ?? "") {
    const mode = MODES[m];
    if (mode) icon("", mode[0], t(mode[1]));
  }
  if (where !== "page") icon(g.playtime ? "" : "dim", "clock", playedLabel(g.playtime, knownTime(g)));
  for (const s of new Set(g.egg !== undefined ? [] : g.stores.split(","))) {
    if (LOGOS[s])
      f.push([
        "store",
        <svg viewBox="0 0 24 24">
          <path d={LOGOS[s]} />
        </svg>,
        where === "lib" ? "" : t(LABELS[s] ?? s),
      ]);
  }
  const update = where !== "page" && g.installed && g.needsUpdate;
  if (update) icon("warn", "down", g.updateSize ? t("Mise à jour : {size} à télécharger", { size: sizeLabel(g.updateSize) }) : t("Mise à jour à faire"));
  else if (g.egg !== undefined) icon("", "clock", "???");
  else if (g.installed) icon("ok", "check", size ? `${t("Installé")} · ${sizeLabel(size)}` : t("Installé"));
  else icon("no", "down", size ? `${t("Non installé")} · ${sizeLabel(size)}` : est ? `${t("Non installé")} · ${est}` : t("Non installé"));
  return (
    <>
      {f.map(([cls, svg, label], k) => (
        <span key={`${label}-${k}`} className={`fact ${cls}`} style={{ "--k": k } as CSSProperties}>
          {svg}
          {label}
        </span>
      ))}
    </>
  );
}
