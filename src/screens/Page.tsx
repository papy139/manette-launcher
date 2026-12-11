import { invoke } from "@tauri-apps/api/core";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { focusGame } from "../ambience";
import { Achievements } from "../components/Achievements";
import { useExeIcon } from "../components/DefaultArt";
import { GameEdit } from "../components/GameEdit";
import { Scan } from "../components/Scan";
import { Glyph } from "../components/Glyph";
import { gameArt } from "../art";
import { Ident } from "../components/Ident";
import { ownExe, storePages } from "../components/Stores";
import { press } from "../feedback";
import { Facts, ICONS, sizeLabel } from "../icons";
import { currentDevice, idleFor, onAction, type Action } from "../input";
import { rollDice } from "../dice";
import { launchGame, openStorePage } from "../launch";
import { onTrailerEnd, replayTrailer, setFrameShot, setTrailerLoop, setVolumeTarget } from "../media";
import { shortDate, t } from "../i18n";
import { lineMove, moveInRow } from "../nav";
import { knownTime, inLang, REVIEW } from "../rails";
import { SFX } from "../sfx";
import { getMeta, type SteamMeta } from "../steam";
import { useStore, overlayOpen } from "../store";
import { loopOn } from "../loop";
import { isSpacewar } from "../spacewar";
import type { Game } from "../types";
import { claim, claimLabel, day, freeLine, hideFree } from "./Home";

const DUR_SHORT: Record<string, [ReactNode, string]> = { C: ["<10h", "Pour le finir"], M: ["10-30h", "Pour le finir"], L: ["30h+", "Pour le finir"] };

type Btn = "claim" | "play" | "dice" | "fav" | "store" | "edit" | "hide";

const count = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(".", t(","))} M` : n >= 1e3 ? `${Math.round(n / 1e3)} k` : String(n));

export function Page() {
  const visible = useStore((s) => s.screen === "page");
  const pageId = useStore((s) => s.pageGameId);
  const allGames = useStore((s) => s.allGames);
  const pageFree = useStore((s) => s.pageFree);
  const isOn = useStore((s) => s.running.includes(s.pageGameId ?? -1));
  const game = useMemo(() => (pageFree?.id === pageId ? pageFree : (allGames.find((g) => g.id === pageId) ?? null)), [pageId, pageFree, allGames]);
  const [got, setGot] = useState<[string | null, SteamMeta | null]>([null, null]);
  const meta = game?.steamAppId && got[0] === game.steamAppId ? got[1] : null;
  const [zone, setZone] = useState<"btn" | "shot">("btn");
  const [idx, setIdx] = useState(0);
  const [auto, setAuto] = useState(false);
  const [pop, setPop] = useState(0);
  const reader = useStore((s) => s.reader);
  const descRef = useRef<HTMLParagraphElement>(null);
  const readRef = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  const pageDice = useStore((s) => s.pageDice);
  const manual = !!game?.stores.split(",").some(ownExe);
  const exeIcon = useExeIcon(game && !gameArt(game, "library_hero") ? game.exe : null);
  const keys: Btn[] = game?.free
    ? ["claim", "hide"]
    : game?.egg
      ? ["fav", "hide"]
      : ["play", ...(pageDice ? ["dice" as const] : []), manual ? "edit" : "store", "fav", "hide"];
  const [editing, setEditing] = useState<false | "edit" | "new">(false);
  const [scan, setScan] = useState(false);
  const pokes = useRef({ n: 0, at: 0 });

  useEffect(() => {
    if (visible) return;
    setScan(false);
    pokes.current.n = 0;
  }, [visible]);

  useEffect(() => {
    let alive = true;
    const id = game?.steamAppId;
    if (id)
      void getMeta(id).then((m) => {
        if (alive) setGot([id, m]);
      });
    return () => {
      alive = false;
    };
  }, [game?.id, game?.steamAppId]);

  useEffect(() => {
    const ed = useStore.getState().pageEdit;
    setEditing(visible && !!game && ed === game.id ? "new" : false);
    if (visible && ed !== null) useStore.setState({ pageEdit: null });
    if (visible && game) {
      setZone("btn");
      setIdx(0);
      focusGame(game, "page");
    }
    if (!visible) {
      setFrameShot(null);
      setVolumeTarget("home", 600);
    }
  }, [visible, game?.id]);
  useEffect(() => {
    if (visible && game) focusGame(game, "page");
  }, [game?.steamAppId, game?.customArt, game?.pick]);

  const raw =
    (game && isSpacewar(game) ? t("Banc d'essai multijoueur de Steamworks, appid 480. Personne n'y joue vraiment.") : "") || meta?.desc || game?.epicDesc || "";
  const lang = useStore((s) => s.settings.lang);
  const native = !raw || inLang(raw, lang);
  const [tr, setTr] = useState(["", ""]);
  const desc = native ? raw : tr[0] === lang + raw ? tr[1]! : "";
  useEffect(() => {
    if (native) return;
    let alive = true;
    invoke<string>("translate", { text: raw, to: lang }).then(
      (out) => {
        if (alive) setTr([lang + raw, out]);
      },
      () => {
        if (alive) setTr([lang + raw, raw]);
      },
    );
    return () => {
      alive = false;
    };
  }, [raw, lang]);

  useEffect(() => {
    const el = descRef.current;
    setLong(!!el && el.scrollHeight > el.clientHeight + 2);
  }, [desc, game?.id, visible]);

  // La description prend tout l'espace vertical libre : si le jeu n'a ni captures ni tags,
  // le texte s'affiche en entier au lieu d'être coupé à six lignes.
  const mainRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const main = mainRef.current;
    const el = descRef.current;
    if (!main || !el) return;
    const fit = () => {
      if (!el.isConnected) return;
      // On mesure les autres blocs : leurs hauteurs plus les espaces de la colonne. Ce qui reste
      // revient à la description (la marge automatique des boutons absorbe simplement le surplus).
      const kids = [...main.children].filter((c) => c !== el);
      let fixed = 0;
      for (const k of kids) fixed += k.getBoundingClientRect().height;
      const gap = parseFloat(getComputedStyle(main).rowGap) || 0;
      const avail = Math.max(0, Math.round(main.clientHeight - fixed - gap * kids.length));
      el.style.maxHeight = `${avail}px`;
      const overflow = el.scrollHeight > el.clientHeight + 2;
      setLong((was) => (was === overflow ? was : overflow));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(main);
    return () => ro.disconnect();
  }, [desc, game?.id, visible, long, meta]);

  const shots = meta?.shots ?? [];
  useEffect(() => {
    if (!visible) return;
    const shot = zone === "shot" ? (shots[idx] ?? null) : null;
    setFrameShot(shot, auto);
    setVolumeTarget(shot ? "shot" : "page", shot ? 500 : 600);
  }, [visible, zone, idx, meta, auto]);

  const act = (i: number, g: Game) => {
    const { showToast } = useStore.getState();
    const k = latest.current.keys[i];
    press(document.querySelectorAll("#pActions .btn")[i]);
    if (k === "claim") claim(g);
    if (k === "hide" && g.free) {
      hideFree(g);
      return useStore.getState().closePage();
    }
    if (k === "play") {
      if (isSpacewar(g)) {
        const now = Date.now();
        if (now - pokes.current.at > 1400) pokes.current.n = 0;
        pokes.current.at = now;
        if (++pokes.current.n >= 5) {
          pokes.current.n = 0;
          SFX.ok();
          setScan(true);
        }
        return;
      }
      SFX.ok();
      launchGame(g);
    }
    if (k === "dice") {
      SFX.ok();
      rollDice();
    }
    if (k === "fav") {
      const v = !g.favorite;
      v ? SFX.love() : SFX.unlove();
      useStore.getState().patchGame(g.id, { favorite: v });
      setPop((p) => (v ? p + 1 : -Math.abs(p) - 1));
      invoke("set_favorite", { gameId: g.id, favorite: v }).then(
        () => showToast(v ? t("Ajouté aux favoris") : t("Retiré des favoris"), v ? "heart" : undefined),
        () => {
          useStore.getState().patchGame(g.id, { favorite: !v });
          showToast(t("Impossible d'enregistrer"));
        },
      );
    }
    if (k === "edit") {
      SFX.ok();
      setEditing("edit");
    }
    if (k === "hide") {
      const v = !g.hidden;
      SFX.toggle();
      invoke("set_hidden", { gameId: g.id, hidden: v }).then(
        () => {
          showToast(
            v ? t("{name} masqué · Paramètres > Avancé > Jeux masqués pour le retrouver", { name: g.name }) : t("{name} n'est plus masqué", { name: g.name }),
          );
          if (v) useStore.getState().closePage();
          useStore.getState().patchGame(g.id, { hidden: v });
        },
        () => showToast(t("Impossible d'enregistrer")),
      );
    }
    if (k === "store") {
      if (storePages(g.stores).length > 1) {
        SFX.ok();
        useStore.getState().setConfirm(g, true);
      } else openStorePage(g);
    }
  };

  const latest = useRef({ zone, idx, shots, game, keys, long, visible, auto, scan });
  latest.current = { zone, idx, shots, game, keys, long, visible, auto, scan };
  useEffect(() => {
    if (!visible) return;
    setTrailerLoop(false);
    return () => setTrailerLoop(true);
  }, [visible]);
  useEffect(() => {
    setAuto(false);
  }, [game?.id, visible]);
  useEffect(
    () =>
      onTrailerEnd(() => {
        const { visible, zone, shots } = latest.current;
        if (!visible) return;
        if (zone === "btn" && shots.length && idleFor() > 15000 && !overlayOpen(useStore.getState())) {
          setZone("shot");
          setIdx(0);
          setAuto(true);
        } else replayTrailer();
      }),
    [],
  );
  useEffect(() => {
    if (!auto) return;
    const id = setInterval(() => setIdx((i) => (i + 1) % Math.max(1, latest.current.shots.length)), 6000);
    return () => clearInterval(id);
  }, [auto]);
  useEffect(
    () =>
      onAction((a: Action) => {
        const s = useStore.getState();
        if (s.screen !== "page" || overlayOpen(s)) return;
        if (latest.current.auto) setAuto(false);
        const { zone, idx, shots, game, keys } = latest.current;
        if (!game || !latest.current.visible || latest.current.scan) return;
        if (s.reader) {
          if (a === "up" || a === "down") readRef.current?.scrollBy({ top: (a === "up" ? -1 : 1) * innerHeight * 0.25, behavior: "smooth" });
          return;
        }
        if (a === "y") {
          if (!latest.current.long) return SFX.edge();
          SFX.ok();
          return s.setReader(true);
        }
        if (a === "left" || a === "right") {
          const n = moveInRow(idx, zone === "btn" ? keys.length : shots.length, a === "left" ? -1 : 1, loopOn());
          if (n === null) return SFX.edge();
          SFX.move();
          setIdx(n);
        } else if (a === "down") {
          const n = zone === "btn" ? lineMove("#pActions > .btn", idx, 1) : null;
          if (n !== null) {
            SFX.move();
            return setIdx(n);
          }
          if (zone === "shot" || !shots.length) return SFX.edge();
          SFX.rail();
          setZone("shot");
          setIdx(0);
        } else if (a === "up") {
          const n = zone === "btn" ? lineMove("#pActions > .btn", idx, -1) : null;
          if (n !== null) {
            SFX.move();
            return setIdx(n);
          }
          if (zone === "btn") return SFX.edge();
          SFX.rail();
          setZone("btn");
          setIdx(0);
        } else if (a === "a" && zone === "btn") {
          act(idx, game);
        }
      }),
    [],
  );

  if (!game) return <section id="page" className="screen off" />;
  const year = meta?.date.match(/\d{4}/)?.[0];
  const credit = [meta?.dev.split(",")[0]?.trim(), year].filter(Boolean).join(" · ");
  const dur = game.duration ? DUR_SHORT[game.duration] : undefined;
  const known = knownTime(game);
  const f = game.free;
  const normal = !f && game.egg === undefined;
  const NA = "—";
  const stat = (value: ReactNode, label: string, hl = false): [ReactNode, string, boolean] => [value, label, hl];
  const sizeValue = game.size
    ? sizeLabel(game.size)
    : !game.installed && (game.estSize || meta?.storage)
      ? `~${sizeLabel((game.estSize || meta?.storage)!)}`
      : NA;
  const sizeName = sizeValue === NA ? "Taille" : game.installed ? "Sur le disque" : "À prévoir";
  const stats: [ReactNode, string, boolean][] = f
    ? [
        ...(f.now && f.until ? [[day(f.until), "Fin de l'offre", true] as [ReactNode, string, boolean]] : []),
        ...(!f.now && f.from ? [[day(f.from), "Début de l'offre", true] as [ReactNode, string, boolean]] : []),
        ...(!game.revScore && meta?.metacritic ? [[String(meta.metacritic), "Metacritic", false] as [ReactNode, string, boolean]] : []),
      ]
    : game.egg !== undefined
      ? [
          ["?", "???", true],
          ["?", "? ??", false],
        ]
      : [
          // Layout universel : ces cases existent pour toutes les fiches, avec « — » quand l'info manque.
          stat(
            game.playtime >= 3600 ? `${Math.round(game.playtime / 3600)} h` : game.playtime > 0 ? "< 1 h" : known ? "0 h" : NA,
            game.playtime ? "Jouées" : "Jamais lancé",
            true,
          ),
          stat(game.lastPlayed ? shortDate(game.lastPlayed) : NA, "Dernière partie"),
          stat(sizeValue, sizeName),
          ...(dur ? [stat(`${game.durGuess ? "~" : ""}${dur[0]}`, dur[1])] : []),
          ...(game.installed && game.needsUpdate
            ? [stat(game.updateSize ? sizeLabel(game.updateSize) : ICONS.down, game.updateSize ? "Mise à jour" : "Mise à jour à faire")]
            : []),
          ...(!game.revScore && meta?.metacritic ? [stat(String(meta.metacritic), "Metacritic")] : []),
        ];
  const review = game.revScore && game.revPct !== null ? game : null;
  const LABEL: Record<Btn, string> = {
    claim: f ? claimLabel(f) : "",
    play: isOn ? "En cours" : game.installed ? "Jouer" : "Installer",
    dice: "Relancer",
    fav: "Favori",
    store: "Magasin",
    edit: "Modifier",
    hide: game.hidden ? "Ne plus masquer" : "Masquer",
  };
  const hover = (z: "btn" | "shot", i: number) => {
    if (currentDevice() === "mouse" && (zone !== z || idx !== i)) {
      SFX.move();
      setZone(z);
      setIdx(i);
    }
  };

  return (
    <section id="page" className={`screen${visible ? "" : " off"}${shots.length ? "" : " noShots"}`}>
      <div id="pMain" ref={mainRef}>
        <Ident game={game} id="pIdent" />
        {credit && <div id="pCredit">{credit}</div>}
        <>
          {game.note && <div className="label">{t("Ma note")}</div>}
          {game.note && <p className="pWhy">{game.note}</p>}
          {desc && (
            <p id="pDesc" className={long ? "long" : ""} ref={descRef}>
              {desc}
            </p>
          )}
          {long && (
            <span
              id="pMore"
              onClick={() => {
                SFX.ok();
                useStore.getState().setReader(true);
              }}
            >
              <Glyph a="y" /> {t("Lire la suite")}
            </span>
          )}
        </>
        <div className="facts" id="pFacts">
          {f ? <span className="fact hl">{freeLine(f)}</span> : <Facts game={game} where="page" />}
        </div>
        {game.exe && (
          <div id="pPath" title={game.exe}>
            <span>{t("Emplacement")}</span>
            {game.exe}
          </div>
        )}
        <div id="pActions">
          {keys.map((k, i) => (
            <span
              key={i}
              className={`btn cut${zone === "btn" && idx === i ? " sel" : ""}${k === "fav" ? ` heartBtn${game.favorite ? " on" : ""}` : ""}${k === "dice" ? " diceBtn" : ""}`}
              title={t(LABEL[k])}
              onMouseEnter={() => hover("btn", i)}
              onClick={() => act(i, game)}
            >
              {k === "dice" && ICONS.dice}
              {k === "fav" && (
                <span className="heart" key={pop}>
                  {ICONS.heart}
                  {pop > 0 &&
                    game.favorite &&
                    Array.from({ length: 8 }, (_, k) => (
                      <i key={k} style={{ "--k": k } as CSSProperties}>
                        {ICONS.heart}
                      </i>
                    ))}
                </span>
              )}
              {k !== "fav" && t(LABEL[k])}
            </span>
          ))}
        </div>
      </div>
      {editing && visible && <GameEdit game={game} fresh={editing === "new"} onClose={() => setEditing(false)} />}
      {visible && game.egg !== undefined && (
        <div id="pExe" className="mys">
          <b>?</b>
        </div>
      )}
      {exeIcon && (
        <div id="pExe">
          <img className="exeBg" alt="" src={exeIcon} />
          <img className="exeIco" alt="" src={exeIcon} />
        </div>
      )}
      <aside id="pStats" className={stats.length + 1 >= 5 ? "many" : ""}>
        {review ? (
          <div className={`stat rev r${review.revScore}`} title={t("{n} avis Steam", { n: count(review.revCount ?? 0) })}>
            <b>{review.revPct} %</b>
            <span>{t(REVIEW[review.revScore!]!)}</span>
          </div>
        ) : normal ? (
          <div className="stat rev na">
            <b>{NA}</b>
            <span>{t("Avis")}</span>
          </div>
        ) : null}
        {stats.map(([v, l, hl]) => (
          <div
            key={l}
            className={`stat${hl ? " hl" : ""}${v === NA ? " na" : ""}${l === "À prévoir" ? " dim" : ""}${l.startsWith("Mise à jour") ? " warn" : ""}`}
          >
            <b>{v}</b>
            <span>{t(l)}</span>
          </div>
        ))}
        <Achievements appid={game.steamAppId} />
      </aside>
      <div id="pShots">
        <div className="label">{t("Captures")}</div>
        {shots.length > 0 ? (
          <div id="pShotsRow">
            {shots.map((u, i) => (
              <div
                key={u}
                className={`shot${zone === "shot" && idx === i ? " sel" : ""}`}
                style={{ backgroundImage: `url("${u}")` }}
                onMouseEnter={() => hover("shot", i)}
              />
            ))}
          </div>
        ) : (
          <p id="pShotsNone">{t("Aucune capture disponible")}</p>
        )}
      </div>
      {reader && (
        <div
          id="reader"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              SFX.back();
              useStore.getState().setReader(false);
            }
          }}
        >
          <div className="rdBox" ref={readRef}>
            <h2>{game.name}</h2>
            <p>{desc}</p>
          </div>
          <p className="rdHint">
            <Glyph a="b" /> {t("fermer · haut / bas pour défiler")}
          </p>
        </div>
      )}
      {scan && <Scan onClose={() => setScan(false)} />}
    </section>
  );
}
