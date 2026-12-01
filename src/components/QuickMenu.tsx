import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useState } from "react";
import { pauseFx } from "../fx";
import { SFX } from "../sfx";
import { useStore, type QmSub } from "../store";
import { Glyph } from "./Glyph";
import { AvatarPicker } from "./Profile";
import { advancedRows, hiddenRows, mainRows, Panel, PANELS } from "./Settings";
import { SteamKey } from "./SteamKey";
import { t } from "../i18n";

const TITLES: Record<NonNullable<QmSub>, string> = {
  profile: "Profil", avatar: "Avatar", sound: "Son", display: "Affichage", advanced: "Avancé", steam: "Tous mes jeux Steam",
  options: "Options", power: "Veille et arrêt du PC", hidden: "Jeux masqués",
};

export function QuickMenu() {
  const open = useStore((s) => s.qmOpen);
  const sub = useStore((s) => s.qmSub);
  const update = useStore((s) => s.update);
  const hiddenGames = useStore((s) => s.hiddenGames);
  const [hasKey, setHasKey] = useState(false);
  const [full, setFull] = useState(false);

  useEffect(() => {
    document.body.classList.toggle("qm", open);
    pauseFx(open);
    if (open) { void getCurrentWindow().isFullscreen().then(setFull); invoke<boolean>("steam_key_status").then(setHasKey, () => {}); }
  }, [open]);

  return (
    <>
      <div id="qmDim" onClick={() => { SFX.back(); useStore.getState().setQm(false); }} />
      <aside id="qm">
        <h3>{t(sub ? TITLES[sub] : "Paramètres")}</h3>
        {open && sub === null && <Panel key="main" id={null} rows={mainRows(full, setFull, hasKey, update)} />}
        {sub === "profile" && <Panel key="profile" id="profile" rows={PANELS.profile} />}
        {sub === "sound" && <Panel key="sound" id="sound" rows={PANELS.sound} />}
        {sub === "display" && <Panel key="display" id="display" rows={PANELS.display} />}
        {sub === "advanced" && <Panel key="advanced" id="advanced" rows={advancedRows(hasKey, hiddenGames.length)} />}
        {sub === "options" && <Panel key="options" id="options" rows={PANELS.options} />}
        {sub === "power" && <Panel key="power" id="power" rows={PANELS.power} />}
        {sub === "hidden" && <Panel key="hidden" id="hidden" rows={hiddenRows(hiddenGames)} />}
        {sub === "avatar" && <AvatarPicker />}
        {sub === "steam" && <SteamKey hasKey={hasKey} onKeyChange={setHasKey} />}
        <p id="qmHint"><Glyph a="b" /> {t(sub ? "pour revenir" : "pour fermer")} · <Glyph a="sound" /> {t("coupe le son à tout moment")}</p>
      </aside>
    </>
  );
}
