/**
 * Nettoyage des artefacts de compilation laissés par les builds locaux.
 *
 * Usage : bun run clean
 *
 * Supprime les caches de debug (reconstructibles par cargo) et les anciens
 * installeurs. Conserve `target/release`, pour que les builds de version
 * n'aient pas à recompiler toutes les dépendances.
 */
import { existsSync, readdirSync, rmSync, statSync, unlinkSync } from "node:fs";
import { join, resolve, sep } from "node:path";

const root = resolve(import.meta.dir, "..");
const target = join(root, "src-tauri", "target");

const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(0)} Mo`;

const size = (path) => {
  if (!existsSync(path)) return 0;
  const stat = statSync(path);
  if (!stat.isDirectory()) return stat.size;
  let total = 0;
  for (const name of readdirSync(path)) total += size(join(path, name));
  return total;
};

const insideTarget = (path) => path.startsWith(target + sep);

if (!existsSync(target)) {
  console.log("Rien à nettoyer : aucun artefact de compilation.");
  process.exit(0);
}

const before = size(target);
let freed = 0;

const remove = (path, label) => {
  if (!existsSync(path) || !insideTarget(path)) return;
  const bytes = size(path);
  rmSync(path, { recursive: true, force: true });
  freed += bytes;
  if (bytes > 0) console.log(`  ${label} : ${mb(bytes)}`);
};

// Caches de debug : gros et reconstruits au prochain `cargo test`.
console.log("Caches de compilation :");
remove(join(target, "debug"), "cache debug");
remove(join(target, "build-temp"), "fichiers temporaires de build");

// Archives laissées par des builds interrompus.
for (const dir of ["debug", "release"]) {
  const base = join(target, dir);
  if (!existsSync(base)) continue;
  for (const name of readdirSync(base, { recursive: true })) {
    if (String(name).endsWith(".temp-archive")) remove(join(base, String(name)), "archive interrompue");
  }
}

// Installeurs : on garde les deux derniers (avec leur signature).
const nsis = join(target, "release", "bundle", "nsis");
if (existsSync(nsis)) {
  const files = readdirSync(nsis)
    .map((name) => ({ name, at: statSync(join(nsis, name)).mtimeMs }))
    .sort((a, b) => b.at - a.at);
  const keep = new Set(files.slice(0, 4).map((f) => f.name));
  for (const { name } of files) {
    if (keep.has(name)) continue;
    const path = join(nsis, name);
    freed += size(path);
    unlinkSync(path);
  }
  console.log(`  anciens installeurs : ${files.length - keep.size} supprimé(s)`);
}

const after = size(target);
console.log(`\nLibéré ${mb(freed)} · artefacts restants : ${mb(after)} (avant : ${mb(before)})`);
