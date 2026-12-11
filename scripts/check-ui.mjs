/**
 * Contrôle d'affichage et de traduction du Manette Launcher.
 *
 * Usage : bun run check
 *   - Traduction : compare les textes passés à t("…") avec src/locales/en
 *   - Affichage : nécessite l'application lancée avec le port de débogage
 *     (WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222)
 *     et vérifie les débordements à 90 %, 100 % et 115 % d'échelle d'interface,
 *     puis la présence de textes français en mode anglais.
 *
 * Aucune modification n'est apportée à l'application : les réglages touchés
 * (échelle, langue) sont restaurés à la fin.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const src = join(root, "src");
const CDP = "http://127.0.0.1:9222";

// ---------------------------------------------------------------------------
// 1. Traduction : textes t("…") sans entrée anglaise
// ---------------------------------------------------------------------------

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

const enDir = join(src, "locales", "en");
const enKeys = new Set();
for (const file of walk(enDir)) {
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    // clé quotée (« {n} jeux ») ou identifiant nu (Annuler:, Installé:) — accents compris
    const m = /^\s*(?:"((?:[^"\\]|\\.)*)"|([^\s"':,{}]+))\s*:/.exec(line);
    if (m) enKeys.add((m[1] ?? m[2]).replace(/\\"/g, '"').normalize("NFC"));
  }
}

const files = walk(src).filter((f) => /\.(ts|tsx)$/.test(f) && !f.includes(`${join("src", "locales")}`));
const missing = new Map();
let dynamic = 0;
let literal = 0;
for (const file of files) {
  const text = readFileSync(file, "utf8");
  // t("texte") et t('texte')
  for (const m of text.matchAll(/\bt\(\s*(["'])((?:\\.|(?!\1).)*)\1/g)) {
    literal++;
    const key = m[2].replace(/\\(["'])/g, "$1").normalize("NFC");
    if (!enKeys.has(key)) {
      const at = file.replace(root + "\\", "").replace(root + "/", "");
      if (!missing.has(key)) missing.set(key, at);
    }
  }
  // appels dynamiques : non vérifiables statiquement
  for (const _ of text.matchAll(/\bt\(\s*(?!["'])/g)) dynamic++;
}

console.log("=== Traduction ===");
console.log(`textes vérifiés : ${literal} · appels dynamiques (non vérifiables) : ${dynamic}`);
if (missing.size === 0) console.log("aucun texte français sans traduction anglaise");
else {
  console.log(`${missing.size} texte(s) sans traduction :`);
  for (const [key, at] of missing) console.log(`  « ${key} »  (${at})`);
}

// ---------------------------------------------------------------------------
// 2. Affichage : débordements par échelle d'interface, puis anglais
// ---------------------------------------------------------------------------

const connect = async () => {
  const list = await (await fetch(`${CDP}/json`)).json().catch(() => null);
  const page = list?.find((t) => t.type === "page");
  if (!page) return null;
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, ko) => {
    ws.onopen = ok;
    ws.onerror = ko;
  });
  let id = 0;
  const send = (method, params = {}) =>
    new Promise((ok, ko) => {
      const my = ++id;
      const onMsg = (e) => {
        const m = JSON.parse(e.data);
        if (m.id !== my) return;
        ws.removeEventListener("message", onMsg);
        m.error ? ko(new Error(JSON.stringify(m.error))) : ok(m.result);
      };
      ws.addEventListener("message", onMsg);
      ws.send(JSON.stringify({ id: my, method, params }));
    });
  const ev = async (expr) => (await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true })).result?.value;
  const key = async (k) => {
    await ev(`window.dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(k)}, bubbles: true }))`);
    await new Promise((r) => setTimeout(r, 120));
    await ev(`window.dispatchEvent(new KeyboardEvent("keyup", { key: ${JSON.stringify(k)}, bubbles: true }))`);
    await new Promise((r) => setTimeout(r, 420));
  };
  await send("Runtime.enable");
  return { send, ev, key, close: () => ws.close() };
};

// Débordements réels : éléments non rognés par un conteneur (les rails qui défilent
// horizontalement sont donc ignorés), plus quelques boîtes qui doivent tenir dans leur cadre.
const OVERFLOW = `(() => {
  const w = document.documentElement.clientWidth, h = document.documentElement.clientHeight;
  const SKIP = new Set(["bg", "veil", "fx", "grain", "qmDim", "page", "main", "screens"]);
  const clipped = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.overflowX !== "visible" || s.overflowY !== "visible") return true;
    }
    return false;
  };
  const out = [];
  for (const el of document.querySelectorAll("body *")) {
    if (SKIP.has(el.id)) continue;
    if (el.closest(".off, #qm:not(.on), #reader, #toast")) continue;
    const txt = (el.textContent ?? "").replace(/\\s+/g, " ").trim();
    if (!txt) continue;
    const st = getComputedStyle(el);
    if (st.visibility === "hidden" || st.display === "none") continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (r.width >= w * 0.98 || r.height >= h * 0.98) continue;
    if (clipped(el)) continue;
    const right = Math.round(r.right - (w - 2));
    const left = Math.round(2 - r.left);
    const bottom = Math.round(r.bottom - (h - 2));
    if (right > 0 || left > 0 || bottom > 0) {
      const id = el.id ? "#" + el.id : el.className && typeof el.className === "string" ? "." + el.className.split(" ")[0] : el.tagName.toLowerCase();
      out.push({ el: id, right, left, bottom, texte: txt.slice(0, 24) });
    }
  }
  // rangées qui doivent tenir : si le contenu est plus large que la boîte, quelque chose dépasse
  const boxes = [];
  for (const sel of ["#pStats", "#pMain", "#qm", "#pShots", "#topbar", "#qmHint"]) {
    const el = document.querySelector(sel);
    if (!el || el.classList.contains("off") || !el.offsetParent) continue;
    const over = Math.round(el.scrollWidth - el.clientWidth);
    if (over > 2) boxes.push({ el: sel, over });
  }
  // textes coupés (ellipsis) : visibles mais tronqués, souvent le signe d'un manque de place
  const tronques = [];
  for (const el of document.querySelectorAll("body *")) {
    if (el.children.length > 0) continue;
    const txt = (el.textContent ?? "").trim();
    if (txt.length < 4) continue;
    if (el.closest(".off, #qm:not(.on), #reader")) continue;
    const st = getComputedStyle(el);
    if (st.visibility === "hidden" || st.display === "none") continue;
    if (st.textOverflow !== "ellipsis" && st.overflowX !== "hidden") continue;
    if (el.scrollWidth > el.clientWidth + 2) {
      const id = el.id ? "#" + el.id : el.className && typeof el.className === "string" ? "." + el.className.split(" ")[0] : el.tagName.toLowerCase();
      tronques.push({ el: id, texte: txt.slice(0, 24) });
    }
  }
  return { debordements: out.slice(0, 8), total: out.length, boites: boxes, tronques: tronques.slice(0, 6), page: document.documentElement.scrollWidth - w };
})()`;

const cdp = await connect();
if (!cdp) {
  console.log("\n=== Affichage ===");
  console.log("application non jointe : lancez-la avec --remote-debugging-port=9222 pour ce contrôle.");
  process.exit(missing.size ? 1 : 0);
}

const { ev, key, send, close } = cdp;
const settings = await ev(`localStorage.getItem("launcher-settings")`);
const savedSettings = typeof settings === "string" ? settings : null;

const screens = [
  ["accueil", [], "Escape"],
  ["bibliothèque", ["e"], "q"],
  ["stats", ["e", "e", "e"], "q"],
  ["fiche", ["f"], "Escape"],
  // Les paramètres s'ouvrent et se referment sans toucher aux réglages : jamais de gauche/droite ici.
  ["paramètres", ["m"], "Escape"],
];

console.log("\n=== Affichage ===");
let problems = 0;
// Mêmes contrôles pour chaque taille de fenêtre : minimum, plein écran 1080p, puis fenêtre réelle.
const sizes = [
  { name: "1024×576", width: 1024, height: 576 },
  { name: "1920×1080", width: 1920, height: 1080 },
  { name: "maximisée", width: 0, height: 0 },
];
for (const size of sizes) {
  if (size.width) await send("Emulation.setDeviceMetricsOverride", { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: false });
  else await send("Emulation.clearDeviceMetricsOverride", {});
  await new Promise((r) => setTimeout(r, 350));
  for (const ui of [0.9, 1, 1.15]) {
    await ev(`document.documentElement.style.setProperty("--ui", "${ui}")`);
    await ev(`document.querySelector("#qmDim")?.click()`);
    await new Promise((r) => setTimeout(r, 300));
    const results = [];
    for (const [name, keys, back] of screens) {
      for (const k of keys) await key(k);
      const r = await ev(OVERFLOW);
      // Un texte tronqué n'est pas toujours un défaut (sous-titres de cartes, par exemple) :
      // il est signalé mais ne fait pas échouer le contrôle.
      if (r && (r.total > 0 || (r.boites?.length ?? 0) > 0 || (r.tronques?.length ?? 0) > 0)) {
        problems += r.total + (r.boites?.length ?? 0);
        results.push({ name, ...r });
      }
      for (const _ of keys) await key(back);
    }
    await key("Escape");
    const label = `${size.name} · ${Math.round(ui * 100)} %`;
    if (results.length === 0) console.log(`${label} : aucun débordement`);
    else
      for (const r of results) {
        console.log(`${label} · ${r.name} : ${r.total} élément(s) hors écran${r.boites?.length ? `, ${r.boites.length} rangée(s) trop large(s)` : ""}`);
        for (const d of r.debordements) console.log(`    ${d.el}  (droite +${d.right} / gauche +${d.left} / bas +${d.bottom}) « ${d.texte} »`);
        for (const b of r.boites ?? []) console.log(`    ${b.el}  dépasse de ${b.over} px dans son cadre`);
        for (const tr of r.tronques ?? []) console.log(`    ${tr.el}  texte tronqué « ${tr.texte} »`);
      }
  }
}
// Fiche : le bloc Captures et les quatre chiffres universels doivent toujours être là.
// On l'ouvre via la recherche (chemin fiable quel que soit l'état de départ).
await send("Emulation.setDeviceMetricsOverride", { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false }).catch(() => {});
await ev(`document.documentElement.style.setProperty("--ui", "1")`);
await key("Escape");
await key("Escape");
await ev(`window.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true }))`);
await new Promise((r) => setTimeout(r, 400));
const saisie = await ev(`(() => {
  const inp = document.querySelector("#srBar input, #search input");
  if (!inp) return false;
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
  set.call(inp, "");
  inp.dispatchEvent(new Event("input", { bubbles: true }));
  set.call(inp, "e");
  inp.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
})()`);
let ouvert = false;
if (saisie) {
  await new Promise((r) => setTimeout(r, 700));
  for (let i = 0; i < 6; i++) await key("ArrowDown");
  await key("Enter");
  await new Promise((r) => setTimeout(r, 1200));
  ouvert = (await ev(`document.querySelector(".screen:not(.off)")?.id`)) === "page";
}
const fiche = ouvert
  ? await ev(`(() => ({
      stats: document.querySelectorAll("#pStats .stat").length,
      shots: !!document.querySelector("#pShots"),
      vide: !!document.querySelector("#pShotsNone"),
    }))()`)
  : null;
if (!fiche) {
  console.log("fiche : ouverture automatique impossible, contrôle de structure ignoré (vérifier à la main)");
} else if (fiche.stats < 4 || !fiche.shots) {
  problems++;
  console.log(`fiche : structure incomplète ${JSON.stringify(fiche)}`);
} else console.log(`fiche : bloc Captures présent, ${fiche.stats} cases de chiffres${fiche.vide ? ", état vide affiché" : ""}`);
await key("Escape");
await send("Emulation.clearDeviceMetricsOverride", {}).catch(() => {});

// Réglages de l'utilisateur : on remet exactement l'état observé au départ.
const restore = async (session, settings) => {
  if (settings) await session.ev(`localStorage.setItem("launcher-settings", ${JSON.stringify(settings)})`);
  const scale = settings ? (JSON.parse(settings).uiScale ?? 1) : 1;
  await session.ev(`document.documentElement.style.setProperty("--ui", "${scale}")`);
};

// Anglais : on bascule le réglage persisté, on recharge, on relit les textes visibles.
if (savedSettings) {
  const patched = savedSettings.replace(/"lang":"fr"/, '"lang":"en"');
  if (patched !== savedSettings) {
    console.log("\n=== Anglais ===");
    await ev(`localStorage.setItem("launcher-settings", ${JSON.stringify(patched)})`);
    await send("Page.reload", { ignoreCache: false }).catch(() => {});
    await new Promise((r) => setTimeout(r, 3500));
    const again = await connect();
    if (again) {
      const suspects = await again.ev(`(() => {
        const fr = /[àâçéèêëîïôûùüÿœ]|\\b(jeu|jeux|succès|paramètres|accueil|bibliothèque|recherche|temps|avis|note|durée|taille|disque)\\b/i;
        const out = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while (walker.nextNode() && out.length < 25) {
          const t = walker.currentNode.textContent.trim();
          if (t.length > 2 && fr.test(t)) out.push(t.slice(0, 60));
        }
        return out;
      })()`);
      if (suspects.length === 0) console.log("aucun texte français visible en mode anglais");
      else {
        problems += suspects.length;
        console.log(`${suspects.length} texte(s) français en mode anglais :`);
        for (const s of suspects) console.log(`  « ${s} »`);
      }
      await restore(again, savedSettings);
      await again.send("Page.reload", { ignoreCache: false }).catch(() => {});
      again.close();
    }
  }
}

// Filet de sécurité : l'application est rechargée avec les réglages d'origine.
close();
await new Promise((r) => setTimeout(r, 300));
const final = await connect();
if (final) {
  const now = await final.ev(`localStorage.getItem("launcher-settings")`);
  const changed = now !== savedSettings;
  await restore(final, savedSettings);
  await final.send("Page.reload", { ignoreCache: false }).catch(() => {});
  final.close();
  if (changed) {
    problems++;
    console.log("\nRéglages modifiés pendant le contrôle : ils ont été remis en état.");
  }
}
console.log(problems === 0 && missing.size === 0 ? "\nTout est bon." : `\n${problems + missing.size} point(s) à corriger.`);
process.exit(problems === 0 && missing.size === 0 ? 0 : 1);
