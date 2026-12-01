/**
 * Provenance d'un jeu : le logo de chaque magasin, en bas à droite des jaquettes.
 * Logos simplifiés, dessinés au trait ; un magasin inconnu ici affiche son initiale.
 */
import type { JSX } from "react";

const LOGOS: Record<string, JSX.Element> = {
  Steam: <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5" /><circle cx="15.5" cy="9" r="2.6" /><path d="M13.6 10.7 9.6 14.3" /><circle cx="8.4" cy="15.4" r="1.7" /></svg>,
  Epic: <svg viewBox="0 0 24 24"><path d="M5 3h14v14.5L12 21l-7-3.5Z" /><path d="M14.5 7h-5v7h5M9.5 10.5h4" /></svg>,
  "Ubisoft Connect": <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M16.5 12a4.5 4.5 0 1 1-4.5-4.5" /><circle cx="12" cy="12" r="1.2" /></svg>,
  "Microsoft Store": <svg viewBox="0 0 24 24" className="fill"><rect x="4" y="4" width="7.2" height="7.2" /><rect x="12.8" y="4" width="7.2" height="7.2" /><rect x="4" y="12.8" width="7.2" height="7.2" /><rect x="12.8" y="12.8" width="7.2" height="7.2" /></svg>,
  GOG: <svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="4" /><path d="M15.5 9.2a3.6 3.6 0 1 0 0 5.6V12h-2.6" /></svg>,
  "Steam Shortcuts": <svg viewBox="0 0 24 24"><path d="M10 14 20 4M13.5 4H20v6.5" /><path d="M20 14v6H4V4h6" /></svg>,
};
const LABELS: Record<string, string> = { "Steam Shortcuts": "Raccourci Steam" };

export function Stores({ stores }: { stores: string }) {
  const list = [...new Set(stores.split(","))].filter((s) => s && s !== "Inconnu");
  if (!list.length) return null;
  return (
    <span className="stores">
      {list.map((s) => <i key={s} title={LABELS[s] ?? s}>{LOGOS[s] ?? <b>{s[0]}</b>}</i>)}
    </span>
  );
}
