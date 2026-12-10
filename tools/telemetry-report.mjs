/**
 * Rapport de télémétrie du Manette Launcher.
 * Usage : bun tools/telemetry-report.mjs [jours]
 * Lit les compteurs publics anonymes (aucune authentification, aucun compte).
 */
const API = "https://abacus.jasoncameron.dev";
const NS = "manette-launcher";
const days = Number(process.argv[2] ?? 14);
const VERSION = "1_4_0";

const get = async (key) => {
  try {
    const r = await fetch(`${API}/get/${NS}/${key}`);
    if (!r.ok) return null;
    const j = await r.json();
    return typeof j.value === "number" ? j.value : null;
  } catch {
    return null;
  }
};
const dayKeys = Array.from({ length: days }, (_, i) => new Date(Date.now() - i * 86400000).toISOString().slice(0, 10).replace(/-/g, "")).reverse();

const total = await get("install");
console.log(`Installs (compteur) : ${total ?? "?"}`);
console.log(`\nJour        actifs lancem. err. accueil biblio stats rech.  dé ajout`);
for (const d of dayKeys) {
  const [dau, launch, err, home, lib, stats, search, dice, add] = await Promise.all([
    get(`dau_${d}`),
    get(`launch_${d}`),
    get(`err_${d}`),
    get(`scr_home_${d}`),
    get(`scr_lib_${d}`),
    get(`scr_stats_${d}`),
    get(`act_search_${d}`),
    get(`act_dice_${d}`),
    get(`act_add_game_${d}`),
  ]);
  const f = (v) => String(v ?? 0).padStart(4);
  console.log(`${d}  ${f(dau)}  ${f(launch)}  ${f(err)}  ${f(home)}  ${f(lib)}  ${f(stats)}  ${f(search)}  ${f(dice)}  ${f(add)}`);
}
const versions = await Promise.all(dayKeys.map((d) => get(`ver_${VERSION}_${d}`)));
console.log(`\nVersion 1.4.0 vue : ${versions.reduce((n, v) => n + (v ?? 0), 0)} fois sur ${days} jours`);
console.log("Écrans suivis : home, lib, fav, rand, stats, page · actions : search, dice, add_game");