import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { onAction } from "../input";
import { moveInRow } from "../nav";
import { SFX } from "../sfx";
import { loadGames, useStore } from "../store";
import { loopOn } from "../loop";
import { ask } from "./Ask";
import { Glyph } from "./Glyph";
import { locale, t } from "../i18n";
import { ICONS } from "../icons";

type Item = "open" | "field" | "ok" | "clear";

export function ItchKey({ hasKey, onKeyChange }: { hasKey: boolean; onKeyChange: (has: boolean) => void }) {
  const [sel, setSel] = useState(0);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const running = useRef(false);
  const items: Item[] = hasKey ? ["clear"] : ["open", "field", "ok"];
  const latest = useRef({ sel, items, value });
  latest.current = { sel, items, value };

  const submit = (key: string) => {
    if (running.current || !key.trim()) return;
    running.current = true;
    setBusy(true);
    setMsg({ text: t("itch.io cherche vos jeux…"), err: false });
    invoke<number>("itch_key_set", { key })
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
                  : t("Clé enregistrée : la bibliothèque était déjà à jour"),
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
      invoke("open_itch_key_page").catch(() => setMsg({ text: t("Impossible d'ouvrir le navigateur"), err: true }));
    } else if (it === "field") {
      SFX.ok();
      field.current?.focus();
    } else if (it === "ok") submit(value);
    else if (it === "clear")
      ask({
        title: t("Retirer la clé itch.io ?"),
        text: t("Les jeux déjà ajoutés restent. Il faudra recoller la clé pour que les nouveaux achats arrivent tout seuls."),
        yes: t("Retirer la clé"),
        onYes: () =>
          invoke("itch_key_clear").then(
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
        if (!s.qmOpen || s.qmSub !== "itch") return;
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
      }),
    [],
  );

  const cls = (it: Item) => `qi${items[sel] === it ? " sel" : ""}`;
  const hover = (it: Item) => () => {
    const i = items.indexOf(it);
    if (i >= 0 && sel !== i) setSel(i);
  };

  if (hasKey)
    return (
      <div id="steamKey">
        <div className="keyDone">
          {ICONS.check}
          <b>{t("Validé")}</b>
        </div>
        <p className="qmText">{t("Votre bibliothèque itch.io est récupérée automatiquement, jeux installés ou non.")}</p>
        <div className={cls("clear")} onMouseEnter={hover("clear")} onClick={() => act("clear")}>
          <span>{t("Retirer la clé")}</span>
        </div>
        {msg && <p className={`qmMsg${msg.err ? " err" : ""}`}>{msg.text}</p>}
        <p className="qmText dim">
          {t("La clé reste sur ce PC et ne sert qu'à lire la liste de vos jeux.")} <Glyph a="b" /> {t("pour revenir.")}
        </p>
      </div>
    );

  return (
    <div id="steamKey">
      <p className="qmText">
        {t("itch.io garde vos achats sur son site. Avec une")} <b>{t("clé API gratuite")}</b>
        {t(", l'app récupère toute votre bibliothèque, même les jeux qui ne sont pas installés.")}
      </p>
      <ol className="qmSteps">
        <li>
          <span>{t("Ouvrez la page itch.io ci-dessous et connectez-vous.")}</span>
        </li>
        <li>
          <span>{t("Créez une clé, puis copiez-la.")}</span>
        </li>
        <li>
          <span>{t("Collez-la ici (Ctrl+V) et validez.")}</span>
        </li>
      </ol>
      <div className={cls("open")} onMouseEnter={hover("open")} onClick={() => act("open")}>
        <span>{t("Ouvrir la page itch.io")}</span>
      </div>
      <div className={cls("field")} onMouseEnter={hover("field")} onClick={() => act("field")}>
        <input
          ref={field}
          className="keyField"
          type="password"
          spellCheck={false}
          autoComplete="off"
          maxLength={200}
          placeholder={t("Clé API (collez-la ici)")}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onFocus={() => setSel(1)}
        />
      </div>
      <div className={cls("ok")} onMouseEnter={hover("ok")} onClick={() => act("ok")}>
        <span>{t(busy ? "Recherche…" : "Valider")}</span>
      </div>
      {msg && <p className={`qmMsg${msg.err ? " err" : ""}`}>{msg.text}</p>}
      <p className="qmText dim">
        {t("La clé reste sur ce PC et ne sert qu'à lire la liste de vos jeux.")} <Glyph a="b" /> {t("pour revenir.")}
      </p>
    </div>
  );
}
