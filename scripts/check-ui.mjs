/**
 * Contrôle d'affichage et de traduction du Manette Launcher.
 *
 * Usage : bun run check
 *   - Traduction : compare les textes passés à t("…") avec src/locales/en
 *   - Affichage : nécessite l'application lancée avec le port de débogage
 *     (WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222)
 *     et vérifie les débordements à 90 %, 100 % et 115 % d'échelle d'interface
 *     sur Accueil, Bibliothèque, Favoris, Random, Stats, Fiche et Paramètres
 *     (menu rapide, Avancé, Clés API), puis la présence de textes français en
 *     mode anglais.
 *
 * Les réglages touchés (échelle, langue), le viewport et les surcouches ouvertes
 * sont restaurés dans un bloc finally. Un contrôle qui ne peut pas s'exécuter
 * (application non jointe, écran non atteint, fiche non ouverte, anglais non
 * vérifié) fait échouer le script avec un code de sortie non nul.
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
// 2. Affichage : débordements par échelle d'interface, structure de fiche, anglais
// ---------------------------------------------------------------------------

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const CDP_TIMEOUT = 4000;

const connect = async () => {
  try {
    const res = await fetch(`${CDP}/json`, { signal: AbortSignal.timeout(CDP_TIMEOUT) });
    if (!res.ok) return null;
    const list = await res.json();
    if (!Array.isArray(list)) return null;
    const pages = list.filter((t) => t && t.type === "page" && t.webSocketDebuggerUrl);
    // Page de l'application d'abord (évite une éventuelle cible devtools ou about:blank).
    const page = pages.find((t) => /(?:^|\/\/)(?:tauri\.localhost|localhost|127\.0\.0\.1)(?::\d+)?\//.test(t.url ?? "")) ?? pages[0];
    if (!page) return null;
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((ok, ko) => {
      const timer = setTimeout(() => ko(new Error("délai d'ouverture WebSocket dépassé")), CDP_TIMEOUT);
      ws.onopen = () => {
        clearTimeout(timer);
        ok();
      };
      ws.onerror = () => {
        clearTimeout(timer);
        ko(new Error("connexion WebSocket refusée"));
      };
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
    const ev = async (expr) => {
      const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
      if (r?.exceptionDetails) throw new Error(`évaluation impossible : ${r.exceptionDetails.text ?? "exception"}`);
      return r?.result?.value;
    };
    const key = async (k) => {
      await ev(`window.dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(k)}, bubbles: true }))`);
      await sleep(120);
      await ev(`window.dispatchEvent(new KeyboardEvent("keyup", { key: ${JSON.stringify(k)}, bubbles: true }))`);
      await sleep(420);
    };
    await send("Runtime.enable");
    return { send, ev, key, close: () => ws.close() };
  } catch {
    return null;
  }
};

// Débordements réels : éléments non rognés par un conteneur (les rails qui défilent
// horizontalement sont donc ignorés), plus quelques boîtes qui doivent tenir dans leur cadre.
// L'ouverture du menu rapide est portée par body.qm (et non par une classe .on sur #qm).
const OVERFLOW = `(() => {
  const w = document.documentElement.clientWidth, h = document.documentElement.clientHeight;
  const SKIP = new Set(["bg", "veil", "fx", "grain", "qmDim", "page", "main", "screens"]);
  const qmOpen = document.body.classList.contains("qm");
  // Écrans masqués, lecteur, toast et menu rapide fermé ne doivent pas produire de faux positifs.
  const skipIn = (el) => !!el.closest(".off, #reader, #toast") || (!qmOpen && !!el.closest("#qm"));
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
    if (skipIn(el)) continue;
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
  // #qm est position: fixed : offsetParent vaut null et ne peut pas servir de test de visibilité.
  const visibleBox = (el) => {
    if (!el || skipIn(el)) return false;
    const st = getComputedStyle(el);
    if (st.visibility === "hidden" || st.display === "none") return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  // Le panneau du menu rapide défile verticalement (overflow-y: auto) : ses lignes sont donc
  // ignorées par le scan général (clippées), mais sa largeur doit tenir dans #qm.
  for (const sel of ["#pStats", "#pMain", "#qm", "#qm .panel", "#pShots", "#top", "#qmHint"]) {
    const el = document.querySelector(sel);
    if (!visibleBox(el)) continue;
    const over = Math.round(el.scrollWidth - el.clientWidth);
    if (over > 2) boxes.push({ el: sel, over });
  }
  // textes coupés (ellipsis) : visibles mais tronqués, souvent le signe d'un manque de place
  const tronques = [];
  for (const el of document.querySelectorAll("body *")) {
    if (el.children.length > 0) continue;
    const txt = (el.textContent ?? "").trim();
    if (txt.length < 4) continue;
    if (skipIn(el)) continue;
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

// Textes français visibles en mode anglais : on ignore les écrans masqués, les surcouches
// fermées et tout ce qui vient des jeux ou de l'utilisateur (noms, descriptions, chemins, notes),
// qui ne sont pas traduits par l'application.
const ENGLISH = `(() => {
  const fr = /[àâçéèêëîïôûùüÿœ]|\\b(jeu|jeux|succès|paramètres|accueil|bibliothèque|recherche|temps|avis|note|durée|taille|disque)\\b/i;
  const qmClosed = !document.body.classList.contains("qm");
  const SKIP = ".off, #reader, #toast, #splash, #welcome, #search, .confirmLayer, #padKb, #sortVeil, #roulette";
  const CONTENT = ".card:not(.addCard), #ident, #pIdent, #pDesc, .pWhy, #pPath, #pCredit, #brand .who, .qiGame, .stTop, .srRes, .av";
  const out = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode() && out.length < 25) {
    const node = walker.currentNode;
    const text = (node.textContent ?? "").replace(/\\s+/g, " ").trim();
    if (text.length <= 2) continue;
    const el = node.parentElement;
    if (!el) continue;
    if (el.closest("script, style, noscript, svg, template")) continue;
    if (el.closest(SKIP)) continue;
    if (qmClosed && el.closest("#qm")) continue;
    if (el.closest(CONTENT)) continue;
    const st = getComputedStyle(el);
    if (st.visibility === "hidden" || st.display === "none" || st.opacity === "0") continue;
    if (!fr.test(text)) continue;
    out.push(text.slice(0, 60));
  }
  return out;
})()`;

// État de l'application : écran actif, surcouches, focus des onglets.
const STATE = `(() => {
  const screens = [...document.querySelectorAll(".screen:not(.off)")].map((e) => e.id);
  return {
    screens,
    active: screens.length === 1 ? screens[0] : null,
    qm: document.body.classList.contains("qm"),
    search: !!document.querySelector("#search"),
    reader: !!document.querySelector("#reader"),
    layer: !!document.querySelector(".confirmLayer"),
    sort: !!document.querySelector("#sortVeil"),
    padKb: !!document.querySelector("#padKb"),
    tabs: !!document.querySelector("#sections.keyfocus"),
    welcome: !!document.querySelector("#welcome"),
    splash: !!document.querySelector("#splash"),
  };
})()`;

// Prête = document chargé, coquille montée, splash terminé.
const READY = `(() => ({
  ready: document.readyState === "complete",
  home: !!document.querySelector("#home"),
  top: !!document.querySelector("#top"),
  splash: !!document.querySelector("#splash"),
  welcome: !!document.querySelector("#welcome"),
}))()`;

const TABS = ["home", "lib", "fav", "rand", "stats"];
// Une fiche est ouverte via la recherche : on essaie les caractères les plus probables
// jusqu'à trouver un jeu (les noms sont normalisés sans accents ni ponctuation).
const QUERY_CHARS = "eaiosrtnulcdmpbgvhfkwxyzjq0123456789";

const parseSettings = (raw) => {
  if (typeof raw !== "string") return null;
  try {
    const v = JSON.parse(raw);
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
};

const sameJson = (a, b) => {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== typeof b) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((v, i) => sameJson(v, b[i]));
  }
  if (typeof a === "object") {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && sameJson(a[k], b[k]));
  }
  return false;
};

const runDisplay = async (cdp) => {
  let session = cdp;
  let problems = 0;
  let savedSettings = null;
  let savedUi = "";
  let savedLang = null;
  let captured = false;
  let settingsWritten = false;

  const fail = (msg) => {
    problems++;
    console.log(`ÉCHEC : ${msg}`);
  };
  const send = (method, params = {}) => session.send(method, params);
  const ev = (expr) => session.ev(expr);
  const key = (k) => session.key(k);

  const waitReady = async (s, timeout = 10000) => {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      try {
        const st = await s.ev(READY);
        if (st?.ready && st.home && st.top && !st.splash) return st;
      } catch {
        // navigation en cours
      }
      await sleep(250);
    }
    return null;
  };

  // Se reconnecte si la session courante est morte (par exemple après un rechargement raté).
  const ensureSession = async () => {
    try {
      await ev("1");
      return true;
    } catch {
      // session probablement fermée : on retente une connexion
    }
    for (let i = 0; i < 12; i++) {
      await sleep(400);
      const next = await connect();
      if (!next) continue;
      if (await waitReady(next, 2000)) {
        try {
          session.close();
        } catch {
          // déjà fermée
        }
        session = next;
        return true;
      }
      next.close();
    }
    return false;
  };

  // Recharge la page puis rouvre une connexion ; null si le rechargement ou la reconnexion échoue.
  // Un marqueur global (effacé par le rechargement) permet de distinguer l'ancien document
  // du nouveau, même si la reconnexion précède la fin de la navigation.
  const reload = async (s, timeout = 12000) => {
    try {
      await s.ev(`window.__checkUiReload = true`);
    } catch {
      // le document peut déjà être en cours de navigation
    }
    try {
      await s.send("Page.reload", { ignoreCache: false });
    } catch {
      // la cible peut avoir déjà commencé à recharger
    }
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      await sleep(400);
      const next = await connect();
      if (!next) continue;
      let reloaded = false;
      try {
        reloaded = (await next.ev(`typeof window.__checkUiReload === "undefined"`)) === true;
      } catch {
        // contexte en cours de navigation
      }
      if (reloaded && (await waitReady(next, 3000))) {
        try {
          s.close();
        } catch {
          // déjà fermée
        }
        return next;
      }
      next.close();
    }
    try {
      s.close();
    } catch {
      // déjà fermée
    }
    return null;
  };

  const probe = async () => {
    const st = await ev(STATE);
    return (
      st ?? {
        screens: [],
        active: null,
        qm: false,
        search: false,
        reader: false,
        layer: false,
        sort: false,
        padKb: false,
        tabs: false,
        welcome: false,
        splash: false,
      }
    );
  };

  // Ferme tout ce qui peut bloquer la navigation : menu rapide, recherche, lecteur,
  // confirmations, tri, clavier virtuel, onglets, onboarding. Retourne l'état final.
  const closeOverlays = async () => {
    for (let i = 0; i < 14; i++) {
      const st = await probe();
      if (st.splash) {
        await sleep(500);
        continue;
      }
      if (st.welcome) return { ok: false, reason: "l'onboarding (#welcome) est affiché" };
      if (st.qm) {
        await ev(`document.querySelector("#qmDim")?.click(); true`);
        await sleep(300);
        continue;
      }
      if (st.search || st.reader || st.layer || st.sort || st.padKb || st.tabs || st.active === "page") {
        await key("Escape");
        continue;
      }
      if (st.active === null) {
        await sleep(250);
        continue;
      }
      return { ok: true };
    }
    return { ok: false, reason: "surcouche impossible à fermer (menu, recherche, lecteur, confirmation, tri, clavier ou onglets)" };
  };

  // Navigation explicite et vérifiée : avance (e) ou recule (q) jusqu'à l'écran voulu,
  // puis vérifie l'écran actif via .screen:not(.off).
  const goto = async (target) => {
    if (!TABS.includes(target)) return { ok: false, reason: `écran inconnu « ${target} »` };
    for (let i = 0; i < 12; i++) {
      const st = await probe();
      if (st.active === target) return { ok: true };
      if (st.splash) {
        await sleep(500);
        continue;
      }
      if (st.welcome) return { ok: false, reason: "l'onboarding (#welcome) est affiché" };
      if (st.qm || st.search || st.reader || st.layer || st.sort || st.padKb || st.tabs || st.active === "page") {
        const closed = await closeOverlays();
        if (!closed.ok) return closed;
        continue;
      }
      if (st.active === null) {
        await sleep(250);
        continue;
      }
      if (!TABS.includes(st.active)) return { ok: false, reason: `écran actif inattendu « ${st.active} »` };
      const ci = TABS.indexOf(st.active);
      const ti = TABS.indexOf(target);
      if (ci === ti) return { ok: false, reason: "écran actif inchangé après navigation" };
      await key(ti > ci ? "e" : "q");
    }
    const st = await probe();
    return { ok: st.active === target, reason: `écran « ${target} » non atteint (écran actif : « ${st.active ?? "aucun"} »)` };
  };

  const qmPanelInfo = () =>
    ev(`(() => {
      const title = (document.querySelector("#qm h3")?.textContent ?? "").trim();
      const rows = [...document.querySelectorAll("#qm .panel .qi")].map((e) => ({
        label: (e.querySelector(":scope > span:not(.val)")?.textContent ?? "").trim(),
        sel: e.classList.contains("sel"),
      }));
      return { open: document.body.classList.contains("qm"), title, rows };
    })()`);

  // Ouvre le menu rapide (touche m) et vérifie l'état body.qm ; réessaie si une
  // confirmation (mise à jour) a intercepté la touche.
  const openQm = async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const closed = await closeOverlays();
      if (!closed.ok) return closed;
      const home = await goto("home");
      if (!home.ok) return home;
      await key("m");
      await sleep(150);
      const info = await qmPanelInfo();
      if (info?.open) return { ok: true, ...info };
    }
    return { ok: false, reason: "le menu rapide ne s'ouvre pas (touche m)" };
  };

  // Sélectionne la ligne dont le libellé correspond puis valide (Entrée) pour ouvrir
  // le sous-écran. La ligne sélectionnée est relue dans le DOM à chaque pas.
  const openQmRow = async (rx, name) => {
    for (let i = 0; i < 20; i++) {
      const info = await qmPanelInfo();
      if (!info?.open) return { ok: false, reason: "menu rapide fermé" };
      const target = info.rows.findIndex((r) => rx.test(r.label));
      if (target < 0) return { ok: false, reason: `ligne « ${name} » introuvable dans « ${info.title} »` };
      const sel = info.rows.findIndex((r) => r.sel);
      if (sel < 0) return { ok: false, reason: `aucune ligne sélectionnée dans « ${info.title} »` };
      if (sel === target) break;
      if (i === 19) return { ok: false, reason: `ligne « ${name} » non sélectionnée dans « ${info.title} »` };
      await key(sel < target ? "ArrowDown" : "ArrowUp");
    }
    await key("Enter");
    await sleep(150);
    const after = await qmPanelInfo();
    if (!after?.open) return { ok: false, reason: "menu rapide fermé après validation" };
    return { ok: true, title: after.title };
  };

  // Ouvre une fiche via la recherche : chemin fiable dès que la bibliothèque contient un jeu.
  const openFiche = async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const closed = await closeOverlays();
      if (!closed.ok) return closed;
      const home = await goto("home");
      if (!home.ok) return home;
      await key("/");
      await sleep(250);
      const opened = await ev(`!!document.querySelector("#search input")`);
      if (!opened) continue;
      let found = false;
      for (const ch of QUERY_CHARS) {
        await ev(`(() => {
          const inp = document.querySelector("#search input");
          if (!inp) return false;
          const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
          set.call(inp, ${JSON.stringify(ch)});
          inp.dispatchEvent(new Event("input", { bubbles: true }));
          return true;
        })()`);
        await sleep(220);
        const count = await ev(`document.querySelectorAll("#search .srRes .card").length`);
        if (typeof count === "number" && count > 0) {
          found = true;
          break;
        }
      }
      if (!found) {
        await key("Escape");
        return { ok: false, reason: "aucun jeu trouvé par la recherche (bibliothèque vide ou noms non reconnus)" };
      }
      await ev(`document.querySelector("#search .srRes .card")?.click(); true`);
      for (let i = 0; i < 20; i++) {
        await sleep(150);
        if ((await probe()).active === "page") {
          await sleep(300);
          return { ok: true };
        }
      }
      const st = await probe();
      await closeOverlays();
      return { ok: false, reason: `la fiche ne s'est pas ouverte après le clic sur un résultat (écran actif : « ${st.active ?? "aucun"} »)` };
    }
    return { ok: false, reason: "la recherche ne s'ouvre pas (touche /)" };
  };

  // Ferme la fiche et une éventuelle recherche rouverte au retour (searchBack).
  const closeFiche = async () => {
    for (let i = 0; i < 10; i++) {
      const st = await probe();
      if (st.active !== "page" && !st.search && !st.reader) return { ok: true };
      await key("Escape");
    }
    const st = await probe();
    return { ok: false, reason: `fiche impossible à fermer (écran « ${st.active ?? "aucun"} », recherche ${st.search ? "ouverte" : "fermée"})` };
  };

  const scanEnglish = async () => {
    const suspects = await ev(ENGLISH);
    if (!Array.isArray(suspects)) {
      fail("anglais : lecture des textes visibles impossible");
      return;
    }
    if (suspects.length === 0) {
      console.log("aucun texte français visible en mode anglais");
      return;
    }
    problems += suspects.length;
    console.log(`${suspects.length} texte(s) français en mode anglais${suspects.length >= 25 ? " (plafond de 25 atteint)" : ""} :`);
    for (const s of suspects) console.log(`  « ${s} »`);
  };

  // Bascule le réglage persisté, recharge, vérifie que l'anglais est réellement appliqué,
  // puis scanne les textes visibles. Un rechargement ou une reconnexion raté fait échouer
  // le contrôle (plus de saut silencieux).
  const checkEnglish = async () => {
    console.log("\n=== Anglais ===");
    if (savedSettings === null) {
      fail("anglais : réglage « launcher-settings » absent — contrôle non exécuté");
      return;
    }
    const parsed = parseSettings(savedSettings);
    if (!parsed) {
      fail("anglais : réglage « launcher-settings » illisible — contrôle non exécuté");
      return;
    }
    if (parsed.lang === "en") {
      // Déjà en anglais : on vérifie l'écran visible sans modifier les réglages.
      const pageLang = await ev(`document.documentElement.lang`);
      if (pageLang !== "en") {
        fail(`anglais : la page n'est pas en anglais (lang=« ${pageLang ?? "?"} »)`);
        return;
      }
      const closed = await closeOverlays();
      if (!closed.ok) {
        fail(`anglais : ${closed.reason}`);
        return;
      }
      const home = await goto("home");
      if (!home.ok) {
        fail(`anglais : ${home.reason}`);
        return;
      }
      await scanEnglish();
      return;
    }
    if (parsed.lang !== "fr") {
      fail(`anglais : langue « ${parsed.lang} » non gérée — contrôle non exécuté`);
      return;
    }
    console.log("bascule en anglais…");
    settingsWritten = true;
    const patched = JSON.stringify({ ...parsed, lang: "en" });
    await ev(`localStorage.setItem("launcher-settings", ${JSON.stringify(patched)})`);
    const next = await reload(session);
    if (!next) {
      fail("anglais : rechargement ou reconnexion impossible — contrôle non exécuté");
      return;
    }
    session = next;
    const ready = await waitReady(session, 8000);
    if (!ready) {
      fail("anglais : application non prête après rechargement — contrôle non exécuté");
      return;
    }
    const applied = parseSettings(await ev(`localStorage.getItem("launcher-settings")`))?.lang;
    const pageLang = await ev(`document.documentElement.lang`);
    if (applied !== "en" || pageLang !== "en") {
      fail(`anglais : le rechargement n'a pas activé l'anglais (réglage « ${applied ?? "?"} », page « ${pageLang ?? "?"} »)`);
      return;
    }
    const home = await goto("home");
    if (!home.ok) {
      fail(`anglais : ${home.reason}`);
      return;
    }
    await scanEnglish();
  };

  const runChecks = async () => {
    const boot = await waitReady(session, 12000);
    if (!boot) {
      fail("application non prête : écran d'accueil introuvable après 12 s");
      return;
    }
    if (boot.welcome) {
      fail("onboarding non terminé (#welcome affiché) : contrôle d'affichage impossible");
      return;
    }
    const rawSettings = await ev(`localStorage.getItem("launcher-settings")`);
    savedSettings = typeof rawSettings === "string" ? rawSettings : null;
    savedUi = String((await ev(`document.documentElement.style.getPropertyValue("--ui")`)) ?? "");
    savedLang = parseSettings(savedSettings)?.lang ?? null;
    captured = true;

    console.log("\n=== Affichage ===");

    // Fiche : le bloc Captures et les quatre chiffres universels doivent toujours être là.
    // L'ouverture passe par la recherche (chemin fiable dès que la bibliothèque contient un jeu).
    let ficheEnabled = false;
    const fiche = await openFiche();
    if (!fiche.ok) {
      fail(`fiche : ouverture impossible (${fiche.reason}) — contrôle de structure et mesure de la fiche non exécutés`);
    } else {
      ficheEnabled = true;
      const structure = await ev(`(() => ({
        stats: document.querySelectorAll("#pStats .stat").length,
        shots: !!document.querySelector("#pShots"),
        vide: !!document.querySelector("#pShotsNone"),
        main: !!document.querySelector("#pMain"),
      }))()`);
      if (!structure || structure.stats < 4 || !structure.shots || !structure.main) {
        fail(`fiche : structure incomplète ${JSON.stringify(structure)}`);
      } else {
        console.log(`fiche : bloc Captures présent, ${structure.stats} cases de chiffres${structure.vide ? ", état vide affiché" : ""}`);
      }
      const closed = await closeFiche();
      if (!closed.ok) fail(`fiche : ${closed.reason}`);
    }

    // Mêmes contrôles pour chaque taille de fenêtre : minimum, plein écran 1080p, puis fenêtre réelle.
    const sizes = [
      { name: "1024×576", width: 1024, height: 576 },
      { name: "1920×1080", width: 1920, height: 1080 },
      { name: "maximisée", width: 0, height: 0 },
    ];
    for (const size of sizes) {
      if (size.width) await send("Emulation.setDeviceMetricsOverride", { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: false });
      else await send("Emulation.clearDeviceMetricsOverride", {});
      await sleep(350);
      for (const ui of [0.9, 1, 1.15]) {
        await ev(`document.documentElement.style.setProperty("--ui", ${JSON.stringify(String(ui))})`);
        await sleep(300);
        const label = `${size.name} · ${Math.round(ui * 100)} %`;
        const results = [];
        let failures = 0;
        const failHere = (msg) => {
          problems++;
          failures++;
          console.log(`ÉCHEC ${label} · ${msg}`);
        };
        const measure = async (name) => {
          const r = await ev(OVERFLOW);
          if (!r) throw new Error("mesure de débordement illisible");
          const rows = Array.isArray(r.boites) ? r.boites.length : 0;
          // Un texte tronqué n'est pas toujours un défaut (sous-titres de cartes, par exemple) :
          // il est signalé mais ne fait pas échouer le contrôle.
          if (r.total > 0 || rows > 0 || (r.tronques?.length ?? 0) > 0) {
            problems += r.total + rows;
            results.push({
              name,
              total: r.total,
              debordements: r.debordements ?? [],
              boites: r.boites ?? [],
              tronques: r.tronques ?? [],
            });
          }
        };

        // Les cinq onglets, dans l'ordre réel : Accueil → Bibliothèque → Favoris → Random → Stats.
        for (const [id, name] of [
          ["home", "Accueil"],
          ["lib", "Bibliothèque"],
          ["fav", "Favoris"],
          ["rand", "Random"],
          ["stats", "Stats"],
        ]) {
          const nav = await goto(id);
          if (!nav.ok) {
            failHere(`${name} : ${nav.reason}`);
            continue;
          }
          await measure(name);
        }

        // Paramètres : menu rapide ouvert sur l'Accueil, puis sous-écrans « Avancé » et « Clés API ».
        const home = await goto("home");
        if (!home.ok) {
          failHere(`retour à l'Accueil : ${home.reason}`);
        } else {
          const qm = await openQm();
          if (!qm.ok) {
            failHere(`paramètres : ${qm.reason}`);
          } else {
            if (!/^(Paramètres|Settings)$/i.test(qm.title)) failHere(`paramètres : titre inattendu « ${qm.title} »`);
            else if (!qm.rows.length) failHere("paramètres : menu principal vide");
            else await measure("Paramètres · menu");
            const adv = await openQmRow(/^(Avancé|Advanced)$/i, "Avancé");
            if (!adv.ok) failHere(`paramètres · Avancé : ${adv.reason}`);
            else if (!/^(Avancé|Advanced)$/i.test(adv.title)) failHere(`paramètres · Avancé : titre inattendu « ${adv.title} »`);
            else {
              await measure("Paramètres · Avancé");
              const keys = await openQmRow(/^(Clés API|API keys)$/i, "Clés API");
              if (!keys.ok) failHere(`paramètres · Clés API : ${keys.reason}`);
              else if (!/^(Clés API|API keys)$/i.test(keys.title)) failHere(`paramètres · Clés API : titre inattendu « ${keys.title} »`);
              else await measure("Paramètres · Clés API");
            }
            const closed = await closeOverlays();
            if (!closed.ok) failHere(`paramètres : ${closed.reason}`);
          }
        }

        // Fiche (déjà vérifiée en structure) : débordements aux mêmes tailles et échelles.
        if (ficheEnabled) {
          const opened = await openFiche();
          if (!opened.ok) failHere(`Fiche : ${opened.reason}`);
          else {
            await measure("Fiche");
            const closed = await closeFiche();
            if (!closed.ok) failHere(`Fiche : ${closed.reason}`);
          }
        }

        if (results.length === 0) console.log(`${label} : ${failures ? "aucun débordement mesuré (voir ÉCHEC)" : "aucun débordement"}`);
        else {
          for (const r of results) {
            console.log(`${label} · ${r.name} : ${r.total} élément(s) hors écran${r.boites.length ? `, ${r.boites.length} rangée(s) trop large(s)` : ""}`);
            for (const d of r.debordements) console.log(`    ${d.el}  (droite +${d.right} / gauche +${d.left} / bas +${d.bottom}) « ${d.texte} »`);
            for (const b of r.boites) console.log(`    ${b.el}  dépasse de ${b.over} px dans son cadre`);
            for (const tr of r.tronques) console.log(`    ${tr.el}  texte tronqué « ${tr.texte} »`);
          }
          if (failures) console.log(`${label} : contrôle incomplet (voir ÉCHEC)`);
        }
      }
    }

    await checkEnglish();
  };

  // Restauration exacte : surcouches fermées, viewport libéré, --ui remis tel quel,
  // réglages d'origine réécrits puis rechargement si la bascule anglaise a eu lieu.
  const restore = async () => {
    const alive = await ensureSession();
    if (!alive) {
      fail("restauration impossible : application non reconnectée (réglages à vérifier à la main)");
      try {
        session.close();
      } catch {
        // déjà fermée
      }
      return;
    }
    try {
      await closeOverlays();
    } catch {
      // au mieux
    }
    try {
      await send("Emulation.clearDeviceMetricsOverride", {});
    } catch {
      // au mieux
    }
    if (!captured) {
      try {
        session.close();
      } catch {
        // déjà fermée
      }
      return;
    }

    const setUi = async () => {
      if (savedUi === "") await ev(`document.documentElement.style.removeProperty("--ui")`);
      else await ev(`document.documentElement.style.setProperty("--ui", ${JSON.stringify(savedUi)})`);
    };
    try {
      await setUi();
    } catch (e) {
      fail(`restauration de --ui impossible : ${e.message}`);
    }

    let current = null;
    try {
      const raw = await ev(`localStorage.getItem("launcher-settings")`);
      current = typeof raw === "string" ? raw : null;
    } catch (e) {
      fail(`relecture des réglages impossible : ${e.message}`);
    }
    const savedParsed = parseSettings(savedSettings);
    const currentParsed = parseSettings(current);
    if (!settingsWritten && savedSettings !== null && !sameJson(currentParsed, savedParsed)) {
      fail("Réglages modifiés pendant le contrôle : ils ont été remis en état.");
    }
    const touched = settingsWritten || (savedSettings !== null && current !== savedSettings);
    if (savedSettings !== null && (settingsWritten || current !== savedSettings)) {
      try {
        await ev(`localStorage.setItem("launcher-settings", ${JSON.stringify(savedSettings)})`);
      } catch (e) {
        fail(`restauration des réglages impossible : ${e.message}`);
      }
    }
    if (touched) {
      const next = await reload(session);
      if (!next) {
        fail("application non reconnectée après le rechargement de restauration : vérifiez la langue et les réglages à la main");
      } else {
        session = next;
        try {
          const raw = await ev(`localStorage.getItem("launcher-settings")`);
          const after = typeof raw === "string" ? raw : null;
          if (savedSettings !== null && !sameJson(parseSettings(after), savedParsed)) {
            fail(`les réglages relus après restauration diffèrent de l'état initial (${after === null ? "absents" : after.slice(0, 120) + "…"})`);
          }
          const lang = await ev(`document.documentElement.lang`);
          if (savedLang && lang !== savedLang) fail(`langue de l'interface après restauration : « ${lang ?? "?"} » au lieu de « ${savedLang} »`);
          await setUi();
        } catch (e) {
          fail(`vérification des réglages restaurés impossible : ${e.message}`);
        }
      }
    }
    try {
      session.close();
    } catch {
      // déjà fermée
    }
  };

  try {
    await runChecks();
  } catch (err) {
    fail(`erreur inattendue : ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    try {
      await restore();
    } catch (err) {
      fail(`restauration impossible : ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return problems;
};

if (process.argv.includes("--traductions")) process.exit(missing.size ? 1 : 0);
const cdp = await connect();
if (!cdp) {
  console.log("\n=== Affichage ===");
  console.log("application non jointe : lancez-la avec WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222 pour ce contrôle.");
  console.log(`\nContrôle d'affichage non exécuté${missing.size ? ` ; ${missing.size} texte(s) sans traduction` : ""}.`);
  process.exit(1);
}
const problems = await runDisplay(cdp);
const total = problems + missing.size;
console.log(total === 0 ? "\nTout est bon." : `\n${total} point(s) à corriger.`);
process.exit(total === 0 ? 0 : 1);
