import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { SFX } from "../sfx";
import { t } from "../i18n";
import { useStore } from "../store";
import { getVersion } from "@tauri-apps/api/app";
import { lastSent, readDay, readUsage, resetUsage, sendUsage, usageText } from "../telemetry";
import { lastSupabaseSend, sendReports, supabaseReady } from "../supabase";

/** Écran Diagnostics : tout ce qui est collecté, rien de plus. */
export function Diagnostics() {
  const [text, setText] = useState(() => usageText());
  const [sending, setSending] = useState(false);
  const u = readUsage();
  const copy = () => {
    SFX.ok();
    void invoke("copy_text", { text }).catch(() => {});
  };
  const send = () => {
    SFX.ok();
    setSending(true);
    void getVersion()
      .then((v) => Promise.all([sendUsage(v), sendReports(v)]))
      .then(([n, sb]) => {
        const msg = sb ? t("Envoyé sur Supabase") : n ? t("{n} signaux envoyés", { n }) : t("Rien à envoyer aujourd''hui");
        useStore.getState().showToast(msg);
        setText(usageText());
      })
      .finally(() => setSending(false));
  };
  const clear = () => {
    SFX.back();
    resetUsage();
    setText(usageText());
    useStore.getState().showToast(t("Statistiques d'usage réinitialisées"));
  };
  const rows: [string, number][] = Object.entries(u.screens).sort((a, b) => b[1] - a[1]);
  const acts: [string, number][] = Object.entries(u.actions).sort((a, b) => b[1] - a[1]);
  return (
    <div className="diag">
      <p className="diagNote">
        {t("Un résumé anonyme est envoyé une fois par jour (utilisateurs actifs, écrans, version). Aucun pseudo, aucun titre de jeu.")}
      </p>
      <div className="diagGrid">
        <div>
          <b>{u.sessions}</b>
          <i>{t("lancements de l'app")}</i>
        </div>
        <div>
          <b>{u.launches}</b>
          <i>{t("jeux lancés")}</i>
        </div>
        <div>
          <b>{u.errors}</b>
          <i>{t("erreurs")}</i>
        </div>
      </div>
      <h4>{t("Écrans visités")}</h4>
      <ul>
        {rows.length ? (
          rows.map(([k, n]) => (
            <li key={k}>
              <span>{k}</span>
              <b>{n}</b>
            </li>
          ))
        ) : (
          <li>{t("Rien pour l'instant")}</li>
        )}
      </ul>
      <h4>{t("Actions utilisées")}</h4>
      <ul>
        {acts.length ? (
          acts.map(([k, n]) => (
            <li key={k}>
              <span>{k}</span>
              <b>{n}</b>
            </li>
          ))
        ) : (
          <li>{t("Rien pour l'instant")}</li>
        )}
      </ul>
      <div className="diagBtns">
        <span className="btn cut" onClick={copy}>
          {t("Copier le détail")}
        </span>
        <span className="btn cut" onClick={send} aria-busy={sending}>
          {t("Envoyer maintenant")}
        </span>
        <span className="btn cut ghost" onClick={clear}>
          {t("Réinitialiser")}
        </span>
      </div>
      <p className="diagSince">
        {supabaseReady() ? `${t("Supabase")} : ${lastSupabaseSend() || t("pas encore envoyé")}` : `${t("Supabase")} : ${t("non configuré")}`}
      </p>
      <p className="diagSince">
        {t("Depuis le {d}", { d: new Date(u.since).toLocaleDateString() })} · {lastSent() ? t("dernier envoi le {d}", { d: lastSent() }) : t("jamais envoyé")} ·{" "}
        {t("{n} événements aujourd'hui", { n: readDay().screens.length + readDay().actions.length })}
      </p>
    </div>
  );
}
