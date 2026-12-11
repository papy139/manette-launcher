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
const CONNECT = "connect-src 'self' ipc: http://ipc.localhost https://video.akamai.steamstatic.com;";
if (extra && !csp.includes(CONNECT)) throw new Error("connect-src inattendu dans le CSP");
const merged = {
  ...conf,
  app: { ...conf.app, security: { ...conf.app.security, csp: csp.replace(CONNECT, CONNECT.replace(";", `${extra};`)) } },
};
const outDir = resolve(root, "_private");
mkdirSync(outDir, { recursive: true });
const out = resolve(outDir, "tauri.build.json");
writeFileSync(out, JSON.stringify(merged.app.security.csp ? { app: { security: { csp: merged.app.security.csp } } } : {}, null, 2), "utf8");
console.log(host ? `CSP : hôte ajouté (${host.length} caractères)` : "CSP : aucun hôte supplémentaire");

const args = ["tauri", "build", "--config", out];
const p = Bun.spawn(["bunx", ...args], { cwd: root, stdio: ["inherit", "inherit", "inherit"] });
process.exit(await p.exited);
