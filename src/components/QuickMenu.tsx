import { invoke } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useState } from "react";
import { pauseFx } from "../fx";
import { SFX } from "../sfx";
import { useStore, type QmSub } from "../store";
import { Glyph } from "./Glyph";
import { AvatarPicker } from "./Profile";
import { advancedRows, hiddenRows, keysRows, mainRows, Panel, PANELS } from "./Settings";
import { IgdbKey } from "./IgdbKey";
import { ItchKey } from "./ItchKey";
import { SgdbKey } from "./SgdbKey";
import { SteamKey } from "./SteamKey";
import { t } from "../i18n";

const TITLES: Record<NonNullable<QmSub>, string> = {
  profile: "Profil",
  avatar: "Avatar",
  sound: "Son et vibration",
  sounds: "Sons",
  vibration: "Vibration",
  display: "Affichage",
  graphics: "Graphique",
  region: "Langue et région",
  advanced: "Avancé",
  steam: "Steam API",
  igdb: "IGDB API",
  sgdb: "SteamGridDB",
  itch: "itch.io",
  keys: "Clés API",
  options: "Options",
  power: "Veille et arrêt du PC",
  hidden: "Jeux masqués",
};

export function QuickMenu() {
  const open = useStore((s) => s.qmOpen);
  const sub = useStore((s) => s.qmSub);
  const update = useStore((s) => s.update);
  const hiddenGames = useStore((s) => s.hiddenGames);
  const [hasKey, setHasKey] = useState(false);
  const [hasIgdb, setHasIgdb] = useState(false);
  const [hasSgdb, setHasSgdb] = useState(false);
  const [hasItch, setHasItch] = useState(false);
  const [full, setFull] = useState(false);
  const [version, setVersion] = useState("");

  useEffect(() => {
    getVersion().then(setVersion, () => {});
  }, []);

  useEffect(() => {
    document.body.classList.toggle("qm", open);
    pauseFx(open);
    if (open) {
      getCurrentWindow()
        .isFullscreen()
        .then(setFull, () => {});
      invoke<boolean>("steam_key_status").then(setHasKey, () => {});
      invoke<boolean>("igdb_key_status").then(setHasIgdb, () => {});
      invoke<boolean>("sgdb_key_status").then(setHasSgdb, () => {});
      invoke<boolean>("itch_key_status").then(setHasItch, () => {});
    }
  }, [open]);

  return (
    <>
      <div
        id="qmDim"
        onClick={() => {
          SFX.back();
          useStore.getState().setQm(false);
        }}
      />
      <aside id="qm">
        <h3>{t(sub ? TITLES[sub] : "Paramètres")}</h3>
        {open && sub === null && <Panel key="main" id={null} rows={mainRows(full, setFull, update)} />}
        {sub === "profile" && <Panel key="profile" id="profile" rows={PANELS.profile} />}
        {sub === "sound" && <Panel key="sound" id="sound" rows={PANELS.sound} />}
        {sub === "sounds" && <Panel key="sounds" id="sounds" rows={PANELS.sounds} />}
        {sub === "vibration" && <Panel key="vibration" id="vibration" rows={PANELS.vibration} />}
        {sub === "display" && <Panel key="display" id="display" rows={PANELS.display} />}
        {sub === "graphics" && <Panel key="graphics" id="graphics" rows={PANELS.graphics} />}
        {sub === "region" && <Panel key="region" id="region" rows={PANELS.region} />}
        {sub === "advanced" && <Panel key="advanced" id="advanced" rows={advancedRows(hasKey, hasIgdb, hasSgdb, hasItch, hiddenGames.length)} />}
        {sub === "keys" && <Panel key="keys" id="keys" rows={keysRows(hasKey, hasIgdb, hasSgdb, hasItch)} />}
        {sub === "options" && <Panel key="options" id="options" rows={PANELS.options} />}
        {sub === "power" && <Panel key="power" id="power" rows={PANELS.power} />}
        {sub === "hidden" && <Panel key="hidden" id="hidden" rows={hiddenRows(hiddenGames)} />}
        {sub === "avatar" && <AvatarPicker />}
        {sub === "steam" && <SteamKey hasKey={hasKey} onKeyChange={setHasKey} />}
        {sub === "igdb" && <IgdbKey hasKey={hasIgdb} onKeyChange={setHasIgdb} />}
        {sub === "sgdb" && <SgdbKey hasKey={hasSgdb} onKeyChange={setHasSgdb} />}
        {sub === "itch" && <ItchKey hasKey={hasItch} onKeyChange={setHasItch} />}
        <p id="qmHint">
          <Glyph a="b" /> {t(sub ? "pour revenir" : "pour fermer")} · <Glyph a="sound" /> {t("coupe le son à tout moment")}
        </p>
        <p id="qmVersion">{version ? `v${version}` : ""}</p>
      </aside>
    </>
  );
}
