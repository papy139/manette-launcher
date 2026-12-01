import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useState } from "react";
import { SFX } from "../sfx";
import { useStore, type QmSub } from "../store";
import { Glyph } from "./Glyph";
import { AvatarPicker } from "./Profile";
import { advancedRows, mainRows, Panel, PANELS } from "./Settings";
import { SteamKey } from "./SteamKey";

const TITLES: Record<NonNullable<QmSub>, string> = {
  profile: "Profil", avatar: "Avatar", sound: "Son", display: "Affichage", extras: "Extras", advanced: "Avancé", steam: "Tous mes jeux Steam",
};

export function QuickMenu() {
  const open = useStore((s) => s.qmOpen);
  const sub = useStore((s) => s.qmSub);
  const update = useStore((s) => s.update);
  const [hasKey, setHasKey] = useState(false);
  const [full, setFull] = useState(false);

  useEffect(() => {
    document.body.classList.toggle("qm", open);
    if (open) { void getCurrentWindow().isFullscreen().then(setFull); invoke<boolean>("steam_key_status").then(setHasKey, () => {}); }
  }, [open]);

  return (
    <>
      <div id="qmDim" onClick={() => { SFX.back(); useStore.getState().setQm(false); }} />
      <aside id="qm">
        <h3>{sub ? TITLES[sub] : "Paramètres"}</h3>
        {open && sub === null && <Panel key="main" id={null} rows={mainRows(full, setFull, hasKey, update)} />}
        {sub === "profile" && <Panel key="profile" id="profile" rows={PANELS.profile} />}
        {sub === "sound" && <Panel key="sound" id="sound" rows={PANELS.sound} />}
        {sub === "display" && <Panel key="display" id="display" rows={PANELS.display} />}
        {sub === "extras" && <Panel key="extras" id="extras" rows={PANELS.extras} />}
        {sub === "advanced" && <Panel key="advanced" id="advanced" rows={advancedRows(hasKey)} />}
        {sub === "avatar" && <AvatarPicker />}
        {sub === "steam" && <SteamKey hasKey={hasKey} onKeyChange={setHasKey} />}
        <p id="qmHint"><Glyph a="b" /> {sub ? "pour revenir" : "pour fermer"} · <Glyph a="sound" /> coupe le son à tout moment</p>
      </aside>
    </>
  );
}
