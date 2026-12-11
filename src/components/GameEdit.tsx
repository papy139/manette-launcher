import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { currentDevice, getInputScope, onAction, setInputScope } from "../input";
import { moveInRow } from "../nav";
import { SFX } from "../sfx";
import { loadGames, useStore } from "../store";
import { loopOn } from "../loop";
import { shortPath } from "../rails";
import type { Game } from "../types";
import { getLang, t } from "../i18n";
import { ask } from "./Ask";
import { ownExe } from "./Stores";

const SCOPE = "edit";
type Row = "name" | "exe" | "match" | "note" | "image" | "noimage" | "remove" | "done";
const LABEL: Record<Row, string> = {
  name: "Nom",
  exe: "Emplacement",
  match: "Fiche du magasin",
  note: "Note",
  image: "Image",
  noimage: "Retirer l'image",
  remove: "Retirer de la bibliothèque",
  done: "Valider",
};

async function scaled(buf: ArrayBuffer): Promise<string> {
  const img = await createImageBitmap(new Blob([buf]));
  const k = Math.min(1, 1280 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * k);
  c.height = Math.round(img.height * k);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  img.close();
  return c.toDataURL("image/jpeg", 0.86);
}

export function GameEdit({ game, fresh, onClose }: { game: Game; fresh: boolean; onClose: () => void }) {
  const [name, setName] = useState(game.name);
  const [note, setNote] = useState(game.note ?? "");
  const [matches, setMatches] = useState<[string, string, string][] | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [igdb, setIgdb] = useState(true);
  const timer = useRef(0);
  const steam = game.stores.includes("Steam");
  const cur = game.pick ?? game.steamAppId ?? "";
  const shown = pick ?? cur;
  const own = !steam && shown === "";
  const rows: Row[] = [
    "name",
    ...(game.exe ? ["exe" as const] : []),
    ...(steam ? [] : ["match" as const]),
    ...(own ? ["image" as const, ...(game.customArt ? ["noimage" as const] : [])] : []),
    "note",
    ...(game.stores.split(",").some(ownExe) ? ["remove" as const] : []),
    "done",
  ];
  const [sel, setSel] = useState(fresh ? rows.length - 1 : 0);
  const toast = (m: string) => useStore.getState().showToast(m);
  const fail = () => toast(t("Impossible d'enregistrer"));

  useEffect(() => {
    setMatches(null);
    setPick(null);
    let alive = true;
    invoke<[string, string, string][]>("store_matches", { name: game.name, lang: getLang() }).then(
      (m) => {
        if (alive) setMatches(m);
      },
      () => {
        if (alive) setMatches([]);
      },
    );
    invoke<boolean>("igdb_key_status").then(setIgdb, () => {});
    return () => {
      alive = false;
    };
  }, [game.name]);
  const storeOf = (id: string) => (id.startsWith("ms:") ? "Microsoft Store" : id.startsWith("wiki:") ? "Wikipedia" : id.startsWith("igdb:") ? "IGDB" : "Steam");
  const opts: [string, string, string][] = matches
    ? [
        ...(cur && !matches.some((m) => m[0] === cur)
          ? [[cur, cur.startsWith("wiki:") ? cur.slice(5) : game.name, storeOf(cur)] as [string, string, string]]
          : []),
        ...matches,
        ["", "", ""],
        ...(igdb ? [] : [["igdb?", "", ""] as [string, string, string]]),
      ]
    : [];
  const optLabel = (o?: [string, string, string]) => (o?.[0] === "igdb?" ? t("IGDB · clé requise") : o?.[0] ? `${o[1]} · ${o[2]}` : t("Personnalisée"));
  const cycle = (dir: -1 | 1) => {
    if (!opts.length) return SFX.edge();
    const i = opts.findIndex((o) => o[0] === shown);
    const n = opts[(i + dir + opts.length) % opts.length]![0];
    SFX.move();
    setPick(n);
    clearTimeout(timer.current);
    if (n === "igdb?") return toast(t("Ajoute ta clé IGDB dans Paramètres › Avancé pour utiliser ses fiches"));
    timer.current = window.setTimeout(
      () =>
        invoke("set_match", { gameId: game.id, id: n, lang: getLang() }).then(
          async () => {
            await loadGames();
            if (/^\d+$/.test(n)) {
              await invoke("steam_info_batch").catch(() => {});
              await loadGames();
            }
          },
          () => {
            setPick(null);
            fail();
          },
        ),
      500,
    );
  };

  const saveName = (v: string) => {
    const n = v.trim();
    if (!n || n === game.name) return setName(game.name);
    toast(t("Recherche des infos de {name}…", { name: n }));
    invoke<[number, boolean]>("rename_game", { gameId: game.id, name: n }).then(
      async ([id, found]) => {
        await loadGames();
        if (id !== game.id) {
          const s = useStore.getState();
          onClose();
          if (s.screen === "page" && s.pageGameId === game.id) s.openPage(id, s.from);
          return toast(t("{name} était déjà dans ta bibliothèque : les deux sont réunis", { name: n }));
        }
        toast(found ? t("{name} reconnu : infos et images ajoutées", { name: n }) : t("{name} renommé", { name: n }));
        if (found) {
          await invoke("steam_info_batch").catch(() => {});
          await loadGames();
        }
      },
      () => {
        setName(game.name);
        fail();
      },
    );
  };
  const saveNote = (v: string) => {
    if (v.trim() !== (game.note ?? "")) invoke("set_game_extra", { gameId: game.id, note: v }).then(() => loadGames(), fail);
  };
  const setArt = (art: string) => invoke("set_game_extra", { gameId: game.id, art }).then(() => loadGames(), fail);
  const pickImage = async () => {
    const buf = await invoke<ArrayBuffer>("pick_image").catch(() => null);
    if (!buf?.byteLength) return;
    const art = await scaled(buf).catch(() => null);
    if (!art) return toast(t("Image illisible"));
    await setArt(art);
    toast(t("Image ajoutée"));
  };

  const act = (r: Row) => {
    if (r === "name" || r === "note") {
      SFX.ok();
      const isName = r === "name";
      useStore.getState().openKbd({
        title: isName ? "Nom du jeu" : "Note",
        value: isName ? name : note,
        max: isName ? 60 : 200,
        onChange: isName ? setName : setNote,
        onDone: isName ? saveName : saveNote,
      });
      return;
    }
    if (r === "match") return cycle(1);
    if (r === "exe") {
      SFX.ok();
      void invoke<boolean>("set_game_exe", { gameId: game.id }).then(
        async (ok) => {
          if (ok) {
            await loadGames();
            toast(t("Emplacement changé"));
          }
        },
        () => toast(t("Impossible de changer l'emplacement")),
      );
    }
    if (r === "image") {
      SFX.ok();
      void pickImage();
    }
    if (r === "noimage") {
      SFX.back();
      void setArt("");
      setSel(rows.indexOf("image"));
    }
    if (r === "remove") {
      SFX.ok();
      ask({
        title: t("Retirer {name} ?", { name: game.name }),
        text: t("Le jeu reste sur ton PC. Tu pourras le rajouter plus tard."),
        yes: t("Retirer"),
        onYes: () => {
          onClose();
          invoke("remove_game", { gameId: game.id }).then(
            () => {
              toast(t("{name} retiré de la bibliothèque", { name: game.name }));
              useStore.getState().closePage();
              void loadGames();
            },
            () => toast(t("Impossible de retirer ce jeu")),
          );
        },
      });
    }
    if (r === "done") {
      SFX.ok();
      onClose();
    }
  };

  const latest = useRef({ sel, rows, act, cycle });
  latest.current = { sel, rows, act, cycle };
  useEffect(() => {
    const prev = getInputScope();
    setInputScope(SCOPE);
    const off = onAction((a) => {
      const { sel, rows, act } = latest.current;
      if (a === "b") {
        SFX.back();
        return onClose();
      }
      if (a === "up" || a === "down") {
        const n = moveInRow(sel, rows.length, a === "up" ? -1 : 1, loopOn());
        if (n === null) return SFX.edge();
        SFX.move();
        setSel(n);
      } else if ((a === "left" || a === "right") && rows[sel] === "match") latest.current.cycle(a === "left" ? -1 : 1);
      else if (a === "a") act(rows[sel]!);
    }, SCOPE);
    return () => {
      off();
      useStore.getState().closeKbd();
      setInputScope(prev);
    };
  }, []);

  return (
    <div
      id="gameEdit"
      className="confirmLayer"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          SFX.back();
          onClose();
        }
      }}
    >
      <div className="cfBox cut">
        <div className="cfMain">
          <div className="label">{t("Modifier")}</div>
          <h2>{game.name}</h2>
          <div className="geRows">
            {rows.map((r, i) => (
              <div
                key={r}
                className={`geRow${i === sel ? " sel" : ""}${r === "remove" ? " danger" : ""}`}
                onMouseEnter={() => {
                  if (currentDevice() === "mouse" && i !== sel) {
                    SFX.move();
                    setSel(i);
                  }
                }}
                onClick={() => {
                  setSel(i);
                  act(r);
                }}
              >
                <span>{t(LABEL[r])}</span>
                {r === "name" && <em>{name}</em>}
                {r === "exe" && <em title={game.exe ?? ""}>{shortPath(game.exe ?? "")}</em>}
                {r === "match" && (
                  <em className={!matches ? "ph" : shown === "igdb?" ? "need" : ""}>
                    {matches ? `‹ ${optLabel(opts.find((o) => o[0] === shown))} ›` : t("Recherche…")}
                  </em>
                )}
                {r === "note" && <em className={note ? "" : "ph"}>{note || t("Écris ce que tu veux")}</em>}
                {r === "image" && <b>{t(game.customArt ? "Changer ›" : "Choisir ›")}</b>}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
