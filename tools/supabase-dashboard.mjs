/**
 * Tableau de bord local de la télémétrie (Supabase).
 *
 * Usage : bun tools/supabase-dashboard.mjs
 * Lit SUPABASE_URL + SUPABASE_SERVICE_KEY depuis .env.local (ignoré par git),
 * interroge les tables de collecte et produit dashboard.html (ignoré par git).
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const envFile = resolve(root, ".env.local");
const env = { ...process.env };
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
const key = env.SUPABASE_SERVICE_KEY;
if (!url || !key) {
  console.error("SUPABASE_URL et SUPABASE_SERVICE_KEY sont requis dans .env.local");
  process.exit(1);
}

const get = async (path) => {
  const r = await fetch(`${url}/rest/v1/${path}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
  if (!r.ok) throw new Error(`${path} → ${r.status} ${await r.text()}`);
  return r.json();
};

const [reports, logs] = await Promise.all([get("reports?select=*&order=day.desc&limit=5000"), get("logs?select=*&order=day.desc&limit=1000")]);

const short = (d) => d.slice(5);
const uniq = (a) => [...new Set(a)];
const sum = (a) => a.reduce((n, v) => n + (Number(v) || 0), 0);
const avg = (a) => (a.length ? Math.round(sum(a) / a.length) : 0);
const median = (a) => {
  const v = a.filter((x) => Number(x) > 0).sort((x, y) => x - y);
  return v.length ? v[Math.floor(v.length / 2)] : 0;
};
const count = (list, pick) => {
  const m = new Map();
  for (const r of list) for (const k of [].concat(pick(r) ?? [])) if (k) m.set(k, (m.get(k) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
};

const days = uniq(reports.map((r) => r.day))
  .sort()
  .slice(-30);
const byDay = days.map((d) => {
  const rows = reports.filter((r) => r.day === d);
  return {
    day: d,
    installs: uniq(rows.map((r) => r.install_id)).length,
    launches: rows.filter((r) => r.launched).length,
    errors: sum(rows.map((r) => r.errors)),
    boot: avg(rows.map((r) => r.boot_ms)),
    lib: avg(rows.map((r) => r.lib_load_ms)),
    fps: median(rows.map((r) => r.fps)),
    soft: rows.filter((r) => r.gpu === "logiciel").length,
  };
});

const dayMap = new Map(byDay.map((d) => [d.day, d]));
const blank = (day) => ({ day, installs: 0, launches: 0, errors: 0, boot: 0, lib: 0, fps: 0, soft: 0 });
const series = Array.from({ length: 30 }, (_, i) => {
  const day = new Date(Date.now() - (29 - i) * 86400000).toISOString().slice(0, 10);
  return dayMap.get(day) ?? blank(day);
});
const installs = uniq(reports.map((r) => r.install_id)).length;
const last = series[series.length - 2] ?? blank("—");
const soft = reports.filter((r) => r.gpu === "logiciel").length;
const screens = count(reports, (r) => r.screens);
const actions = count(reports, (r) => r.actions);
const gpus = count(reports, (r) => r.gpu);
const versions = count(reports, (r) => r.app_version);
const gfxs = count(reports, (r) => r.gfx);
const langs = count(reports, (r) => r.lang);
const oses = count(reports, (r) => r.os);
const tiles = count(reports, (r) => (r.ui_scale ? `${r.ui_scale}×` : null));

const bars = (rows, total, fmt = (v) => v) =>
  rows
    .slice(0, 8)
    .map(
      ([label, n]) =>
        `<div class="row"><span>${label}</span><div class="bar"><u style="width:${Math.max(3, Math.round((n / Math.max(1, total)) * 100))}%"></u></div><b>${fmt(n)}</b></div>`,
    )
    .join("");

const barsFrom = (series, value, label, fmt) => {
  const max = Math.max(1, ...series.map(value));
  return series
    .map(
      (d, i) =>
        `<div class="col" title="${d.day} · ${fmt(value(d))}"><u style="height:${Math.max(2, Math.round((value(d) / max) * 100))}%"></u><i>${i % 5 === 0 ? short(d.day) : ""}</i></div>`,
    )
    .join("");
};

const card = (value, label, acc = false) => `<div class="card${acc ? " acc" : ""}"><b>${value}</b><i>${label}</i></div>`;
const table = (rows, cols) =>
  rows.length
    ? `<table><thead><tr>${cols.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${rows
        .slice(0, 40)
        .map((r) => `<tr>${cols.map((c) => `<td>${String(r[c.toLowerCase()] ?? r[c] ?? "—")}</td>`).join("")}</tr>`)
        .join("")}</tbody></table>`
    : `<p class="empty">Aucune donnée pour l'instant.</p>`;

const html = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><title>Manette Launcher — télémétrie</title>
<style>
  :root { --bg:#0a0a0e; --ink:#f4f1ea; --ink2:#a9a49b; --ink3:#6e6a63; --acc:#ff8a3d; --line:rgba(255,255,255,.09); }
  *{box-sizing:border-box;margin:0;padding:0}
  body{background:var(--bg);color:var(--ink);font:14px/1.5 "Segoe UI",system-ui,sans-serif;padding:32px 40px 80px;max-width:1400px;margin:0 auto}
  h1{font-size:26px;letter-spacing:.02em}
  h1 span{color:var(--ink3);font-weight:500;font-size:13px;margin-left:12px}
  h2{font-size:11px;letter-spacing:.2em;text-transform:uppercase;color:var(--ink3);margin:34px 0 12px;border-bottom:1px solid var(--line);padding-bottom:8px}
  .kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-top:22px}
  .card{background:linear-gradient(160deg,rgba(255,255,255,.05),rgba(255,255,255,.015));border:1px solid var(--line);padding:14px 16px}
  .card.acc{border-color:rgba(255,138,61,.45)}
  .card b{display:block;font-size:26px;line-height:1.1}
  .card.acc b{color:var(--acc)}
  .card i{font-style:normal;font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:var(--ink3)}
  .chart{display:flex;align-items:flex-end;gap:4px;height:140px;background:rgba(255,255,255,.02);border:1px solid var(--line);padding:10px 12px 6px}
  .chart .col{flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:6px;height:100%}
  .chart u{display:block;width:100%;background:linear-gradient(180deg,var(--acc),rgba(255,138,61,.35));border-radius:1px 1px 0 0}
  .chart i{font-style:normal;font-size:9px;color:var(--ink3);writing-mode:vertical-rl;max-height:44px;overflow:hidden}
  .grid2{display:grid;grid-template-columns:1fr 1fr;gap:24px}
  .row{display:grid;grid-template-columns:110px 1fr 52px;align-items:center;gap:10px;margin-bottom:7px}
  .row span{font-size:12px;color:var(--ink2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .row b{font-size:12px;text-align:right;color:var(--acc)}
  .bar{height:7px;background:rgba(255,255,255,.06)}
  .bar u{display:block;height:100%;background:var(--acc)}
  table{width:100%;border-collapse:collapse;font-size:12px}
  th{text-align:left;font-weight:600;color:var(--ink3);text-transform:uppercase;letter-spacing:.1em;font-size:10px;padding:6px 8px;border-bottom:1px solid var(--line)}
  td{padding:6px 8px;border-bottom:1px solid rgba(255,255,255,.04);color:var(--ink2)}
  .empty{color:var(--ink3);font-size:12px}
  footer{margin-top:40px;color:var(--ink3);font-size:11px}
</style></head><body>
<h1>Manette Launcher — télémétrie <span>généré le ${new Date().toLocaleString("fr-FR")} · ${reports.length} rapports · ${logs.length} messages</span></h1>

<div class="kpis">
  ${card(installs, "installations")}
  ${card(last.installs, "actifs hier", true)}
  ${card(sum(series.map((d) => d.launches)), "rapports avec lancement")}
  ${card(sum(series.map((d) => d.errors)), "erreurs")}
  ${card(`${reports.length ? Math.round((soft / reports.length) * 100) : 0} %`, "rendu logiciel")}
  ${card(last.fps || "—", "fps médian")}
</div>

<h2>Activité — 30 derniers jours</h2>
<div class="chart">${barsFrom(
  series,
  (d) => d.installs,
  "actifs",
  (v) => `${v} actifs`,
)}</div>

<h2>Performance</h2>
<div class="grid2">
  <div><p class="empty">Démarrage (ms, moyenne/jour)</p><div class="chart">${barsFrom(
    series,
    (d) => d.boot,
    "boot",
    (v) => `${v} ms`,
  )}</div></div>
  <div><p class="empty">Chargement de la bibliothèque (ms)</p><div class="chart">${barsFrom(
    series,
    (d) => d.lib,
    "lib",
    (v) => `${v} ms`,
  )}</div></div>
</div>

<h2>Répartitions</h2>
<div class="grid2">
  <div><p class="empty">Carte graphique</p>${bars(gpus, reports.length)}</div>
  <div><p class="empty">Versions</p>${bars(versions, reports.length)}</div>
  <div><p class="empty">Qualité graphique</p>${bars(gfxs, reports.length)}</div>
  <div><p class="empty">Langue</p>${bars(langs, reports.length)}</div>
  <div><p class="empty">Système</p>${bars(oses, reports.length)}</div>
  <div><p class="empty">Taille d'interface</p>${bars(tiles, reports.length)}</div>
</div>

<h2>Écrans et actions</h2>
<div class="grid2">
  <div><p class="empty">Écrans visités</p>${bars(screens, reports.length)}</div>
  <div><p class="empty">Actions utilisées</p>${bars(actions, reports.length)}</div>
</div>

<h2>Parc et rétention</h2>
<div class="kpis">
  ${card(avg(reports.map((r) => r.games)), "jeux en moyenne")}
  ${card((sum(reports.map((r) => r.stores)) / Math.max(1, reports.length)).toFixed(1), "magasins en moyenne")}
  ${card(avg(reports.map((r) => r.device_days)), "jours actifs moyens")}
  ${card(avg(reports.map((r) => r.first_run_days)), "jours depuis l'installation")}
  ${card(avg(reports.map((r) => r.app_minutes)), "minutes d'app / jour")}
</div>

<h2>Erreurs récentes</h2>
${table(
  logs.map((l) => ({ jour: l.day, version: l.app_version, message: l.message })),
  ["Jour", "Version", "Message"],
)}

<footer>Données lues via la clé de service, conservées uniquement sur cet ordinateur. Fichier ignoré par git.</footer>
</body></html>`;

const out = resolve(root, "dashboard.html");
writeFileSync(out, html, "utf8");
console.log(`Tableau de bord écrit : ${out}`);
console.log(`Rapports : ${reports.length} · messages d'erreur : ${logs.length} · installations : ${installs}`);
if (process.platform === "win32") Bun.spawn(["cmd", "/c", "start", "", out], { stdio: ["ignore", "ignore", "ignore"] });
