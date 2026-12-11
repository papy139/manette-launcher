import { useEffect, useState } from "react";
import { achDate, achMasked, loadAchievements } from "../achievements";
import { t } from "../i18n";
import type { AchGame } from "../types";

// Tuile de la fiche : progression des succès Steam, à la manière des autres chiffres du jeu.
// Rien n'est affiché sans appid, sans synchronisation, ou pour un jeu sans succès.
export function Achievements({ appid }: { appid: string | null }) {
  const [data, setData] = useState<AchGame | null>(null);
  useEffect(() => {
    let alive = true;
    setData(null);
    if (!appid) return;
    void loadAchievements(appid).then((a) => {
      if (alive) setData(a);
    });
    return () => {
      alive = false;
    };
  }, [appid]);

  if (!appid || !data || data.total <= 0) return null;
  const last = data.items.find((it) => it.at !== null) ?? null;
  const titre = last ? `${achMasked(last) ? t("Succès secret") : last.name} · ${achDate(last.at as number)}` : undefined;
  return (
    <div className="stat statAch" title={titre}>
      <b>
        {data.unlocked} / {data.total}
      </b>
      <span>{t("Succès")}</span>
    </div>
  );
}
