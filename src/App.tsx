/**
 * Écran de test de la phase 1 (provisoire, remplacé par la vraie UI en phase 2) :
 * vérifie que l'import SQLite et la manette fonctionnent.
 */
import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { onAction, startInput, type Action } from "./input";

/** Miroir de `db::GameRow` côté Rust. */
export interface Game {
  id: number;
  name: string;
  norm: string;
  tags: string;
  finished: boolean;
  pad: number | null;
  genre: string | null;
  modes: string | null;
  duration: string | null;
  pitch: string | null;
  stores: string;
  installed: boolean;
  playtime: number; // secondes
}

const hours = (s: number) => `${Math.round(s / 360) / 10} h`;

export default function App() {
  const [games, setGames] = useState<Game[]>([]);
  const [error, setError] = useState<string>();
  const [last, setLast] = useState<{ a: Action; n: number }>();
  const [sel, setSel] = useState(0);

  useEffect(() => {
    invoke<Game[]>("get_games").then(setGames, (e) => setError(String(e)));
  }, []);

  // Les 30 jeux les plus joués : de quoi tester la navigation haut/bas.
  const top = useMemo(
    () => [...games].sort((a, b) => b.playtime - a.playtime).slice(0, 30),
    [games],
  );

  useEffect(() => startInput(), []);
  useEffect(
    () =>
      onAction((a) => {
        setLast((p) => ({ a, n: (p?.n ?? 0) + 1 }));
        if (a === "nav:down") setSel((i) => Math.min(i + 1, top.length - 1));
        if (a === "nav:up") setSel((i) => Math.max(i - 1, 0));
      }),
    [top.length],
  );

  // Fait défiler la liste pour garder la ligne sélectionnée visible.
  useEffect(() => {
    document.getElementById(`row-${sel}`)?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  const stats = {
    jeux: games.length,
    annotés: games.filter((g) => g.pad !== null).length,
    "Steam + Epic fusionnés": games.filter((g) => g.stores.includes(",")).length,
    installés: games.filter((g) => g.installed).length,
  };

  return (
    <main className="h-screen flex flex-col gap-6 p-8 bg-neutral-950 text-neutral-100">
      <h1 className="text-3xl font-bold">Phase 1 : test du socle</h1>
      {error && <p className="text-red-400">Erreur : {error}</p>}

      <section className="flex gap-4">
        {Object.entries(stats).map(([k, v]) => (
          <div key={k} className="rounded-xl bg-neutral-900 px-5 py-3">
            <div className="text-2xl font-semibold">{v}</div>
            <div className="text-sm text-neutral-400">{k}</div>
          </div>
        ))}
        <div className="rounded-xl bg-neutral-900 px-5 py-3 ml-auto min-w-56">
          <div className="text-2xl font-semibold font-mono">{last ? last.a : "-"}</div>
          <div className="text-sm text-neutral-400">
            dernière action ({last?.n ?? 0}) · manettes : {navigator.getGamepads().filter(Boolean).length}
          </div>
        </div>
      </section>

      <ol className="flex-1 overflow-auto rounded-xl bg-neutral-900 p-2">
        {top.map((g, i) => (
          <li
            id={`row-${i}`}
            key={g.id}
            className={`flex gap-4 rounded-lg px-4 py-2 ${i === sel ? "bg-neutral-100 text-neutral-950" : ""}`}
          >
            <span className="flex-1 truncate">{g.name}</span>
            <span className="opacity-60">{g.stores}</span>
            <span className="w-16 text-right opacity-60">{g.pad !== null ? `🎮 ${g.pad}` : ""}</span>
            <span className="w-20 text-right tabular-nums">{hours(g.playtime)}</span>
          </li>
        ))}
      </ol>
    </main>
  );
}
