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

type Item = "open" | "name" | "url" | "id" | "secret" | "ok" | "clear";
const COPY = { name: "Manette Launcher", url: "https://localhost" };

export function IgdbKey({ hasKey, onKeyChange }: { hasKey: boolean; onKeyChange: (has: boolean) => void }) {
  const [sel, setSel] = useState(0);
  const [id, setId] = useState("");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const fields = { id: useRef<HTMLInputElement>(null), secret: useRef<HTMLInputElement>(null) };
  const items: Item[] = hasKey ? ["clear"] : ["open", "name", "url", "id", "secret", "ok"];
  const latest = useRef({ sel, items, id, secret, busy });
  latest.current = { sel, items, id, secret, busy };
  const toast = (text: string) => useStore.getState().showToast(text);

  const submit = () => {
    const { id, secret, busy } = latest.current;
    if (busy || !id.trim() || !secret.trim()) return SFX.edge();
    setBusy(true);
    setMsg({ text: t("Vérification…"), err: false });
    invoke("igdb_key_set", { id, secret })
      .then(
        () => {
          SFX.win();
          setId("");
          setSecret("");
          onKeyChange(true);
          setMsg({ text: t("Clé IGDB enregistrée"), err: false });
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
      invoke("open_igdb_page").catch(() => toast(t("Impossible d'ouvrir le navigateur")));
    } else if (it === "name" || it === "url")
      invoke("copy_text", { text: COPY[it] }).then(
        () => {
          SFX.ok();
          toast(t("Copié : {v}", { v: COPY[it] }));
        },
        () => {
          SFX.edge();
          toast(t("Impossible de copier"));
        },
      );
    else if (it === "id" || it === "secret") {
      SFX.ok();
      fields[it].current?.focus();
    } else if (it === "ok") submit();
    else
      ask({
        title: t("Retirer la clé IGDB ?"),
        text: t("Les images déjà trouvées restent. Il faudra recoller la clé pour en chercher de nouvelles."),
        yes: t("Retirer la clé"),
        onYes: () =>
          invoke("igdb_key_clear").then(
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
    (["id", "secret"] as const).forEach((k) => {
      if (items[sel] !== k) fields[k].current?.blur();
    });
    root.current?.querySelectorAll(".qi")[sel]?.scrollIntoView({ block: "nearest" });
  }, [sel]);
  useEffect(() => setSel(0), [hasKey]);

  useEffect(
    () =>
      onAction((a) => {
        const s = useStore.getState();
        if (!s.qmOpen || s.qmSub !== "igdb") return;
        const { sel, items } = latest.current;
        if (a === "up" || a === "down") {
          const n = moveInRow(sel, items.length, a === "up" ? -1 : 1, loopOn());
          if (n === null) return SFX.edge();
          SFX.move();
          setSel(n);
        } else if (a === "a") {
          const it = items[sel]!;
          if ((it === "id" || it === "secret") && document.activeElement === fields[it].current) {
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
  const copyRow = (it: "name" | "url", label: string) => (
    <div
      className={`${cls(it)} igRow`}
      onMouseEnter={hover(it)}
      onClick={() => {
        setSel(items.indexOf(it));
        act(it);
      }}
    >
      <span>{t(label)}</span>
      <b>{COPY[it]}</b>
      <em>{t("Copier")}</em>
    </div>
  );
  const field = (it: "id" | "secret", value: string, set: (v: string) => void, ph: string) => (
    <div
      className={cls(it)}
      onMouseEnter={hover(it)}
      onClick={() => {
        setSel(items.indexOf(it));
        fields[it].current?.focus();
      }}
    >
      <input
        ref={fields[it]}
        className="keyField"
        type="password"
        spellCheck={false}
        autoComplete="off"
        maxLength={64}
        placeholder={t(ph)}
        value={value}
        onChange={(e) => set(e.target.value)}
        onFocus={() => setSel(items.indexOf(it))}
      />
    </div>
  );
  if (hasKey)
    return (
      <div id="steamKey" className="igdb" ref={root}>
        <div className="keyDone">
          {ICONS.check}
          <b>{t("Validé")}</b>
        </div>
        <p className="qmText">{t("Votre clé IGDB est enregistrée : elle aide à trouver les jeux absents de Steam.")}</p>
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
      <p className="qmText">{t("Facultatif : une clé IGDB gratuite aide à trouver les jeux absents de Steam.")}</p>
      <ol className="qmSteps igStep">
        <li>
          <span>{t("Ouvrez la page Twitch et connectez-vous (double authentification requise).")}</span>
        </li>
      </ol>
      <div className={cls("open")} onMouseEnter={hover("open")} onClick={() => act("open")}>
        <span>{t("Ouvrir la page Twitch")}</span>
      </div>
      <ol className="qmSteps igStep" style={{ counterReset: "step 1" }}>
        <li>
          <span>{t("Remplissez le formulaire puis cliquez sur « Créer » :")}</span>
        </li>
      </ol>
      {copyRow("name", "Nom")}
      {copyRow("url", "URL de redirection OAuth")}
      <div className="igRow">
        <span>{t("Catégorie")}</span>
        <b>{t("Intégration d'application")}</b>
      </div>
      <div className="igRow">
        <span>{t("Type de client")}</span>
        <b>{t("Confidentiel")}</b>
      </div>
      <ol className="qmSteps igStep" style={{ counterReset: "step 2" }}>
        <li>
          <span>{t("Ouvrez « Gérer », copiez l'ID client, puis cliquez sur « Nouveau secret ». Collez-les ici :")}</span>
        </li>
      </ol>
      {field("id", id, setId, "ID client")}
      {field("secret", secret, setSecret, "Secret client")}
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
