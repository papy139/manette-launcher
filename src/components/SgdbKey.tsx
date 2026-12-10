import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { currentDevice, onAction } from "../input";
import { moveInRow } from "../nav";
import { SFX } from "../sfx";
import { useStore } from "../store";
import { loopOn } from "../loop";
import { ask } from "./Ask";
import { Glyph } from "./Glyph";
import { t } from "../i18n";
import { ICONS } from "../icons";

type Item = "open" | "key" | "ok" | "clear";

export function SgdbKey({ hasKey, onKeyChange }: { hasKey: boolean; onKeyChange: (has: boolean) => void }) {
  const [sel, setSel] = useState(0);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const items: Item[] = hasKey ? ["clear"] : ["open", "key", "ok"];
  const latest = useRef({ sel, items, value, busy });
  latest.current = { sel, items, value, busy };
  const toast = (text: string) => useStore.getState().showToast(text);

  const submit = () => {
    const { value, busy } = latest.current;
    if (busy || !value.trim()) return SFX.edge();
    setBusy(true);
    setMsg({ text: t("Vérification…"), err: false });
    invoke("sgdb_key_set", { key: value })
      .then(
        () => {
          SFX.win();
          setValue("");
          onKeyChange(true);
          setMsg({ text: t("Clé SteamGridDB enregistrée"), err: false });
        },
        (e: unknown) => {
          SFX.edge();
          setMsg({ text: t(String(e)), err: true });
        },
      )
      .finally(() => setBusy(false));
  };

  const act = (it: Item) => {
    if (it === "open") {
      SFX.ok();
      invoke("open_sgdb_page").catch(() => toast(t("Impossible d'ouvrir le navigateur")));
    } else if (it === "key") {
      SFX.ok();
      field.current?.focus();
    } else if (it === "ok") submit();
    else
      ask({
        title: t("Retirer la clé SteamGridDB ?"),
        text: t("Les images déjà trouvées restent. Il faudra recoller la clé pour en chercher de nouvelles."),
        yes: t("Retirer la clé"),
        onYes: () =>
          invoke("sgdb_key_clear").then(
            () => {
              setSel(0);
              onKeyChange(false);
              setMsg({ text: t("Clé retirée"), err: false });
            },
            () => setMsg({ text: t("Action impossible"), err: true }),
          ),
      });
  };

  useEffect(() => {
    if (items[sel] !== "key") field.current?.blur();
    root.current?.querySelectorAll(".qi")[sel]?.scrollIntoView({ block: "nearest" });
  }, [sel]);
  useEffect(() => setSel(0), [hasKey]);

  useEffect(
    () =>
      onAction((a) => {
        const s = useStore.getState();
        if (!s.qmOpen || s.qmSub !== "sgdb") return;
        const { sel, items } = latest.current;
        if (a === "up" || a === "down") {
          const n = moveInRow(sel, items.length, a === "up" ? -1 : 1, loopOn());
          if (n === null) return SFX.edge();
          SFX.move();
          setSel(n);
        } else if (a === "a") {
          const it = items[sel]!;
          if (it === "key" && document.activeElement === field.current) {
            SFX.move();
            setSel(sel + 1);
          } else act(it);
        }
      }),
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
      <div id="steamKey" className="igdb" ref={root}>
        <div className="keyDone">
          {ICONS.check}
          <b>{t("Validé")}</b>
        </div>
        <p className="qmText">{t("Votre clé SteamGridDB est enregistrée : elle complète les jaquettes manquantes.")}</p>
        <div className={cls("clear")} onMouseEnter={hover("clear")} onClick={() => act("clear")}>
          <span>{t("Retirer la clé")}</span>
        </div>
        {msg && <p className={`qmMsg${msg.err ? " err" : ""}`}>{msg.text}</p>}
        <p className="qmText dim">
          {t("La clé reste sur ce PC.")} <Glyph a="b" /> {t("pour revenir.")}
        </p>
      </div>
    );
  return (
    <div id="steamKey" className="igdb" ref={root}>
      <p className="qmText">{t("Facultatif : une clé SteamGridDB gratuite complète les jaquettes des jeux absentes de Steam.")}</p>
      <ol className="qmSteps igStep">
        <li>
          <span>{t("Créez un compte sur SteamGridDB, puis ouvrez vos préférences API.")}</span>
        </li>
      </ol>
      <div className={cls("open")} onMouseEnter={hover("open")} onClick={() => act("open")}>
        <span>{t("Ouvrir la page SteamGridDB")}</span>
      </div>
      <ol className="qmSteps igStep" style={{ counterReset: "step 1" }}>
        <li>
          <span>{t("Copiez la clé générée et collez-la ici :")}</span>
        </li>
      </ol>
      <div
        className={cls("key")}
        onMouseEnter={hover("key")}
        onClick={() => {
          setSel(items.indexOf("key"));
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
          placeholder={t("Clé API")}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onFocus={() => setSel(items.indexOf("key"))}
        />
      </div>
      <div className={cls("ok")} onMouseEnter={hover("ok")} onClick={() => act("ok")}>
        <span>{t(busy ? "Vérification…" : "Valider")}</span>
      </div>
      {msg && <p className={`qmMsg${msg.err ? " err" : ""}`}>{msg.text}</p>}
      <p className="qmText dim">
        {t("La clé reste sur ce PC.")} <Glyph a="b" /> {t("pour revenir.")}
      </p>
    </div>
  );
}
