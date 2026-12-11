/**
 * Build de release : injecte l'hôte du service de synchronisation d'usage dans le CSP,
 * puis lance `tauri build` avec cette configuration fusionnée.
 *
 * L'hôte n'est jamais écrit dans le dépôt : il vient du fichier local `.env.local`.
 * Sans variable d'environnement, le CSP public est utilisé tel quel.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const confPath = resolve(root, "src-tauri/tauri.conf.json");
const conf = JSON.parse(readFileSync(confPath, "utf8"));
const host = (process.env.VITE_USAGE_URL ?? "").replace(/^https?:\/\//, "").replace(/\/.*$/, "");
const csp = conf.app?.security?.csp ?? "";
const extra = host ? ` https://${host}` : "";
if (extra && !csp.includes("connect-src")) throw new Error("connect-src absent du CSP");
const merged = {
  ...conf,
  app: { ...conf.app, security: { ...conf.app.security, csp: csp.replace(/connect-src ([^;]+);/, (_, v) => `connect-src ${v}${extra};`) } },
};
const outDir = resolve(root, "_private");
mkdirSync(outDir, { recursive: true });
const out = resolve(outDir, "tauri.build.json");
writeFileSync(out, JSON.stringify(merged.app.security.csp ? { app: { security: { csp: merged.app.security.csp } } } : {}, null, 2), "utf8");
console.log(host ? `CSP : hôte ajouté (${host.length} caractères)` : "CSP : aucun hôte supplémentaire");

const args = ["tauri", "build", "--config", out];
const p = Bun.spawn(["bunx", ...args], { cwd: root, stdio: ["inherit", "inherit", "inherit"] });
const code = await p.exited;
if (code !== 0) process.exit(code);

// Garde-fou : aucun secret ne doit se retrouver dans le bundle web.
// `import.meta.env` sous forme d'objet inline toutes les variables VITE_* du build.
const leaks = [];
if (process.env.VITE_USAGE_SERVICE_KEY) leaks.push("VITE_USAGE_SERVICE_KEY est défini dans l'environnement de build");
const dist = resolve(root, "dist");
const { readdirSync, statSync } = await import("node:fs");
const scan = (dir) => {
  for (const name of readdirSync(dir)) {
    const file = resolve(dir, name);
    if (statSync(file).isDirectory()) {
      scan(file);
      continue;
    }
    if (!/\.(js|css|html|json)$/i.test(name)) continue;
    const text = readFileSync(file, "utf8");
    for (const [what, needle] of [
      ["clé de service Supabase", "sb_secret"],
      ["variable de service", "VITE_USAGE_SERVICE_KEY"],
      ["clé de service (autre nom)", "SERVICE_KEY"],
    ]) {
      if (text.includes(needle)) leaks.push(`${what} trouvé dans ${file.slice(root.length + 1)}`);
    }
  }
};
if (statSync(dist, { throwIfNoEntry: false })?.isDirectory()) scan(dist);
if (leaks.length) {
  console.error("ARRÊT : le bundle contient un secret ou une variable de service.");
  for (const l of leaks) console.error(`  - ${l}`);
  process.exit(1);
}
console.log("Bundle : aucun secret détecté.");
process.exit(0);

