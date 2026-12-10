import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { currentDevice, onAction } from "../input";
import { moveInRow } from "../nav";
import { SFX } from "../sfx";
import { loadGames, useStore } from "../store";
import { loopOn } from "../loop";
import { ask } from "./Ask";
import { Glyph } from "./Glyph";
import { locale, t } from "../i18n";
import { ICONS } from "../icons";

type Item = "open" | "field" | "ok" | "clear" | "later";

export function SteamKey({
  hasKey,
  onKeyChange,
  scope,
  onLater,
}: {
  hasKey: boolean;
  onKeyChange: (has: boolean) => void;
  scope?: string;
  onLater?: () => void;
}) {
  const [sel, setSel] = useState(0);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const running = useRef(false);
  const items: Item[] = [...(hasKey ? (["clear"] as const) : (["open", "field", "ok"] as const)), ...(onLater ? ["later" as const] : [])];
  const latest = useRef({ sel, items, value });
  latest.current = { sel, items, value };

  const submit = (key: string) => {
    if (running.current || !key.trim()) return;
    running.current = true;
    setBusy(true);
    setMsg({ text: t("Steam cherche vos jeux…"), err: false });
    invoke<number>("steam_key_set", { key })
      .then(
        (added) => {
          SFX.win();
          setValue("");
          onKeyChange(true);
          setMsg({
            text:
              added > 1
                ? t("{n} jeux ajoutés à la bibliothèque", { n: added.toLocaleString(locale()) })
                : added
                  ? t("1 jeu ajouté à la bibliothèque")
                  : t("Clé enregistrée : la bibliothèque était déjà complète"),
            err: false,
          });
          void loadGames();
        },
        (e: unknown) => {
          SFX.edge();
          setMsg({ text: t(String(e)), err: true });
        },
      )
      .finally(() => {
        running.current = false;
        setBusy(false);
      });
  };

  const act = (it: Item) => {
    const { value } = latest.current;
    if (it === "open") {
      SFX.ok();
      invoke("open_steam_key_page").catch(() => setMsg({ text: t("Impossible d'ouvrir le navigateur"), err: true }));
    } else if (it === "field") {
      SFX.ok();
      field.current?.focus();
    } else if (it === "ok") submit(value);
    else if (it === "later") {
      SFX.back();
      onLater?.();
    } else if (it === "clear")
      ask({
        title: t("Retirer la clé Steam ?"),
        text: t("Les jeux déjà ajoutés restent. Il faudra recoller la clé pour que les nouveaux achats arrivent tout seuls."),
        yes: t("Retirer la clé"),
        onYes: () =>
          invoke("steam_key_clear").then(
            () => {
              setSel(0);
              onKeyChange(false);
              setMsg({ text: t("Clé retirée (les jeux ajoutés restent)"), err: false });
            },
            () => setMsg({ text: t("Action impossible"), err: true }),
          ),
      });
  };

  useEffect(() => {
    if (items[sel] !== "field") field.current?.blur();
  }, [sel]);
  useEffect(() => setSel(0), [hasKey]);

  useEffect(
    () =>
      onAction((a) => {
        const s = useStore.getState();
        if (!scope && (!s.qmOpen || s.qmSub !== "steam")) return;
        const { sel, items, value } = latest.current;
        if (a === "up" || a === "down") {
          const n = moveInRow(sel, items.length, a === "up" ? -1 : 1, loopOn());
          if (n === null) return SFX.edge();
          SFX.move();
          setSel(n);
        } else if (a === "a") {
          if (items[sel] === "field" && document.activeElement === field.current) submit(value);
          else if (items[sel]) act(items[sel]);
        }
      }, scope ?? null),
    [],
  );

  const cls = (it: Item) => `qi${items[sel] === it ? " sel" : ""}`;
  const hover = (it: Item) => () => {
    const i = items.indexOf(it);
    if (currentDevice() === "mouse" && sel !== i) {
      SFX.move();
      setSel(i);
    }
  };
  if (hasKey)
    return (
      <div id="steamKey">
        <div className="keyDone">
          {ICONS.check}
          <b>{t("Validé")}</b>
        </div>
        <p className="qmText">{t("Votre clé Steam est enregistrée : tous vos jeux sont récupérés automatiquement.")}</p>
        <div className={cls("clear")} onMouseEnter={hover("clear")} onClick={() => act("clear")}>
          <span>{t("Retirer la clé")}</span>
        </div>
        {onLater && (
          <div className={`${cls("later")} later`} onMouseEnter={hover("later")} onClick={() => act("later")}>
            <span>{t("Plus tard")}</span>
          </div>
        )}
        {msg && <p className={`qmMsg${msg.err ? " err" : ""}`}>{msg.text}</p>}
        <p className="qmText dim">
          {t("La clé reste sur ce PC et ne sert qu'à lire la liste de vos jeux.")}
          {!onLater && (
            <>
              {" "}
              <Glyph a="b" /> {t("pour revenir.")}
            </>
          )}
        </p>
      </div>
    );
  return (
    <div id="steamKey">
      <p className="qmText">
        {t("Steam ne garde sur ce PC que les jeux")} <b>{t("déjà lancés")}</b>. {t("Avec votre clé API Steam (gratuite), l'app récupère aussi")}{" "}
        <b>{t("tous les jeux que vous possédez")}</b>
        {t(", même ceux jamais lancés : de quoi retrouver des idées dans votre propre bibliothèque.")}
      </p>
      <ol className="qmSteps">
        <li>
          <span>{t("Ouvrez la page Steam ci-dessous et connectez-vous.")}</span>
        </li>
        <li>
          <span>
            {t("Nom de domaine : écrivez")} <b>localhost</b>
            {t(", puis acceptez.")}
          </span>
        </li>
        <li>
          <span>{t("Copiez la clé et collez-la ici (Ctrl+V).")}</span>
        </li>
      </ol>
      <div className={cls("open")} onMouseEnter={hover("open")} onClick={() => act("open")}>
        <span>{t("Ouvrir la page Steam")}</span>
      </div>
      <div
        className={cls("field")}
        onMouseEnter={hover("field")}
        onClick={() => {
          setSel(1);
          field.current?.focus();
        }}
      >
        <input
          ref={field}
          className="keyField"
          type="password"
          spellCheck={false}
          autoComplete="off"
          maxLength={64}
          placeholder={t("Clé (32 caractères)")}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onFocus={() => setSel(1)}
        />
      </div>
      <div className={cls("ok")} onMouseEnter={hover("ok")} onClick={() => act("ok")}>
        <span>{t(busy ? "Recherche…" : "Valider")}</span>
      </div>
      {onLater && (
        <div className={`${cls("later")} later`} onMouseEnter={hover("later")} onClick={() => act("later")}>
          <span>{t("Plus tard")}</span>
        </div>
      )}
      {msg && <p className={`qmMsg${msg.err ? " err" : ""}`}>{msg.text}</p>}
      <p className="qmText dim">
        {t("La clé reste sur ce PC et ne sert qu'à lire la liste de vos jeux.")}
        {!onLater && (
          <>
            {" "}
            <Glyph a="b" /> {t("pour revenir.")}
          </>
        )}
      </p>
    </div>
  );
}
