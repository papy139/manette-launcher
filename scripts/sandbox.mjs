/**
 * Bac à sable des magasins : fabrique un faux PC (AppData, ProgramData, Program Files,
 * jeux installés) avec des données réalistes pour les magasins qu'on n'a pas, puis lance
 * l'application dessus avec une base séparée. La vraie bibliothèque n'est pas touchée.
 *
 * Usage : bun run sandbox [--no-launch] [--cdp]
 *   L'application lit MANETTE_SANDBOX : les chemins de l'environnement et la base
 *   (library.db) sont redirigés vers _private/sandbox.
 *   --no-launch : fabrique seulement le faux PC.
 *   --cdp       : ouvre le port de débogage 9222 (pour les contrôles automatiques).
 *
 * Ferme Manette Launcher avant de lancer le bac à sable : une instance déjà ouverte
 * serait réutilisée (instance unique) et ne prendrait pas l'environnement simulé.
 */
import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const dir = join(root, "_private", "sandbox");
const launch = !process.argv.includes("--no-launch");
const cdp = process.argv.includes("--cdp");

// Dossier généré : on repart de zéro à chaque lancement.
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });

const p = (...parts) => join(dir, ...parts);

/** Écrit un fichier (JSON s'il ne s'agit pas d'une chaîne). */
const w = (rel, content) => {
  const file = join(dir, rel);
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, typeof content === "string" ? content : JSON.stringify(content, null, 1), "utf8");
};
/** Crée un faux exécutable (quelques octets suffisent pour la détection). */
const exe = (rel) => {
  const file = join(dir, rel);
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, Buffer.alloc(64, 0x4d));
};

const summary = [];

// ---------------------------------------------------------------------------
// Heroic Games Launcher (%APPDATA%\heroic) — caches locaux, aucune clé
// ---------------------------------------------------------------------------
const fallGuysDir = p("Games", "Epic", "Fall Guys");
exe("Games/Epic/Fall Guys/FallGuys.exe");
w("AppData/Roaming/heroic/legendaryConfig/legendary/installed.json", {
  FallGuys: { app_name: "FallGuys", title: "Fall Guys", install_path: fallGuysDir, is_dlc: false, platform: "Windows" },
});
w("AppData/Roaming/heroic/store_cache/legendary_library.json", {
  library: [
    {
      runner: "legendary",
      app_name: "FallGuys",
      title: "Fall Guys",
      art_square: "https://cdn1.epicgames.com/sandbox/fall-guys/tall.jpg",
      art_cover: "https://cdn1.epicgames.com/sandbox/fall-guys/wide.jpg",
      is_installed: true,
      install: { is_dlc: false, install_path: fallGuysDir, executable: join(fallGuysDir, "FallGuys.exe"), platform: "Windows" },
    },
    {
      runner: "legendary",
      app_name: "Quail",
      title: "20XX",
      art_square: "https://cdn1.epicgames.com/sandbox/20xx/tall.jpg",
      art_cover: "https://cdn1.epicgames.com/sandbox/20xx/wide.jpg",
      is_installed: false,
      install: { is_dlc: false },
    },
    { runner: "legendary", app_name: "Extension1", title: "Extension (DLC)", is_installed: false, install: { is_dlc: true } },
  ],
  "__timestamp.library": "Mon Dec 14 2026 15:00:00 GMT+0100",
});

const hadesDir = p("Games", "GOG", "Hades");
exe("Games/GOG/Hades/Hades.exe");
w("Games/GOG/Hades/goggame-1207658943.info", {
  gameId: "1207658943",
  name: "Hades",
  playTasks: [{ isPrimary: true, type: "FileTask", path: "Hades.exe" }],
});
w("AppData/Roaming/heroic/gog_store/installed.json", {
  installed: [{ appName: "1207658943", install_path: hadesDir, executable: "Hades.exe", platform: "windows", is_dlc: false }],
});
// Jaquettes GOG réelles (api.gog.com/products/1207658930) : The Witcher 2.
const gogWide = "https://images-1.gog-statics.com/0ddfe05d60dac0287f9cde5c31be4582db96a3f93c50a24d3dbed837ab7b7464.jpg";
const gogTall = "https://images-4.gog-statics.com/ad9243ddf6cae5ae408df841014c9a6a34dc42f3f50a31142ec18b922d0aed8f.png";
w("AppData/Roaming/heroic/store_cache/gog_library.json", {
  games: [
    {
      runner: "gog",
      app_name: "1207658930",
      title: "The Witcher 2: Assassins of Kings Enhanced Edition",
      art_square: gogTall,
      art_cover: gogWide,
      art_background: gogWide,
      is_installed: false,
      install: { is_dlc: false },
    },
    { runner: "gog", app_name: "1963513391", title: "Cuphead", is_installed: false, install: { is_dlc: false } },
    { runner: "gog", app_name: "gog-redist", title: "Galaxy Common Redistributables", is_installed: true, install: { is_dlc: true } },
  ],
  "__timestamp.games": "Mon Dec 14 2026 15:00:00 GMT+0100",
});

const amzHeroicDir = p("Games", "Amazon", "Another Amazon Game");
exe("Games/Amazon/Another Amazon Game/AnotherAmazonGame.exe");
w("AppData/Roaming/heroic/nile_config/nile/installed.json", [{ id: "amzn1.adg.product.xyz-789", version: "1.0", path: amzHeroicDir, size: 123456 }]);
w("AppData/Roaming/heroic/store_cache/nile_library.json", {
  library: [
    {
      runner: "nile",
      app_name: "amzn1.adg.product.abc-123",
      title: "Example Amazon Game",
      art_square: "https://m.media-amazon.com/images/I/sandbox-amazon.jpg",
      art_cover: "https://images-na.ssl-images-amazon.com/images/I/sandbox-amazon-wide.jpg",
      is_installed: false,
      install: {},
    },
  ],
  "__timestamp.library": "Mon Dec 14 2026 15:00:00 GMT+0100",
});

const sideDir = p("Games", "Sideload", "Mon Jeu Maison");
exe("Games/Sideload/Mon Jeu Maison/monjeu.exe");
w("AppData/Roaming/heroic/sideload_apps/library.json", {
  games: [
    {
      runner: "sideload",
      app_name: "mon-jeu",
      title: "Mon Jeu Maison",
      is_installed: true,
      folder_name: sideDir,
      install: { executable: join(sideDir, "monjeu.exe"), platform: "Windows", is_dlc: false },
    },
  ],
});
summary.push(
  "Heroic : Epic (Fall Guys installé, 20XX possédé), GOG (The Witcher 2 + Cuphead possédés, Hades installé), Amazon (Example Amazon Game possédé, Another Amazon Game installé), sideload (Mon Jeu Maison installé)",
);

// ---------------------------------------------------------------------------
// GOG Galaxy 2.x (%PROGRAMDATA%\GOG.com\Galaxy\storage\galaxy-2.0.db)
// ---------------------------------------------------------------------------
{
  const dbPath = p("ProgramData", "GOG.com", "Galaxy", "storage", "galaxy-2.0.db");
  mkdirSync(join(dbPath, ".."), { recursive: true });
  const db = new Database(dbPath);
  db.exec(`
    CREATE TABLE LibraryReleases (id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, userId INTEGER NOT NULL, releaseKey TEXT NOT NULL);
    CREATE TABLE ReleaseProperties (releaseKey TEXT NOT NULL, isDlc INTEGER NULL, isVisibleInLibrary INTEGER NULL, gameId TEXT NULL);
    CREATE TABLE UserReleaseProperties (releaseKey TEXT NOT NULL, userId INTEGER NULL, isHidden INTEGER NULL);
    CREATE TABLE GamePieceTypes (id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, type TEXT NOT NULL);
    CREATE TABLE GamePieces (releaseKey TEXT NOT NULL, gamePieceTypeId INTEGER NOT NULL, userId INTEGER NULL, value TEXT NOT NULL);
    INSERT INTO GamePieceTypes (id, type) VALUES (103, 'title'), (35, 'originalTitle');
  `);
  const release = db.prepare("INSERT INTO LibraryReleases (userId, releaseKey) VALUES (1, ?)");
  const prop = db.prepare("INSERT INTO ReleaseProperties (releaseKey, isDlc, isVisibleInLibrary, gameId) VALUES (?, ?, ?, ?)");
  const piece = db.prepare("INSERT INTO GamePieces (releaseKey, gamePieceTypeId, value) VALUES (?, 103, ?)");
  const add = (key, title, { dlc = 0, visible = 1, gameId = "0" } = {}) => {
    release.run(key);
    prop.run(key, dlc, visible, gameId);
    if (title) piece.run(key, JSON.stringify({ title }));
  };
  // Déjà possédé via Heroic (même identifiant produit) : doit fusionner, sans doublon.
  add("gog_1207658930", "The Witcher 2: Assassins of Kings Enhanced Edition", { gameId: "10" });
  // Possédé uniquement dans Galaxy.
  add("gog_1002", "Prison Architect", { gameId: "11" });
  add("gog_1006", "Celeste", { gameId: "12" });
  // DLC, invisible et masqué : ne doivent pas apparaître.
  add("gog_999", "Extension", { dlc: 1, gameId: "13" });
  add("gog_1003", "Jeu invisible", { visible: 0, gameId: "14" });
  add("gog_1004", "Jeu masqué", { gameId: "15" });
  db.prepare("INSERT INTO UserReleaseProperties (releaseKey, userId, isHidden) VALUES ('gog_1004', 1, 1)").run();
  // Jeu d'un autre magasin lié à Galaxy : ignoré (seuls les gog_* sont GOG).
  add("steam_760", "Steam Game", { gameId: "16" });
  db.close();
  summary.push("GOG Galaxy : The Witcher 2 (fusion Heroic), Prison Architect, Celeste possédés ; DLC/invisible/masqué et steam_760 exclus");
}

// ---------------------------------------------------------------------------
// Epic Games (données locales : manifeste installé + bibliothèque possédée)
// ---------------------------------------------------------------------------
w("ProgramData/Epic/EpicGamesLauncher/Data/Manifests/Fortnite.item", {
  DisplayName: "Fortnite",
  AppName: "Fortnite",
  bIsIncompleteInstall: false,
  MainGameAppName: "Fortnite",
});
w("ProgramData/Epic/EpicGamesLauncher/Data/cache/prod/account/sandbox/library-cache.json", {
  items: [
    { appId: { itemId: "Fortnite", namespaceId: "fn", appName: "Fortnite" }, title: "Fortnite", recordType: "APPLICATION" },
    { appId: { itemId: "RL", namespaceId: "rl", appName: "RocketLeague" }, title: "Rocket League", recordType: "APPLICATION" },
  ],
});
summary.push("Epic : Fortnite installé, Rocket League possédé (non installé)");

// ---------------------------------------------------------------------------
// itch.io (base butler.db) et Humble App (config.json)
// ---------------------------------------------------------------------------
{
  const itchDir = p("Games", "itch");
  exe("Games/itch/celeste/Celeste.exe");
  const dbPath = p("AppData", "Roaming", "itch", "db", "butler.db");
  mkdirSync(join(dbPath, ".."), { recursive: true });
  const db = new Database(dbPath);
  db.exec(`
    CREATE TABLE games (id INTEGER, title TEXT);
    CREATE TABLE install_locations (id TEXT, path TEXT);
    CREATE TABLE caves (id TEXT, game_id INTEGER, install_location_id TEXT, install_folder_name TEXT, verdict TEXT);
  `);
  db.prepare("INSERT INTO games VALUES (1, 'Celeste')").run();
  db.prepare("INSERT INTO install_locations VALUES ('loc', ?)").run(itchDir);
  db.prepare("INSERT INTO caves VALUES ('a', 1, 'loc', 'celeste', ?)").run(
    JSON.stringify({ basePath: itchDir, candidates: [{ path: "Celeste.exe", flavor: "windows" }] }),
  );
  db.close();
}
const humbleDir = p("Games", "Humble", "Into the Breach");
exe("Games/Humble/Into the Breach/Breach.exe");
w("AppData/Roaming/Humble App/config.json", {
  "game-collection-sandbox": [{ gameName: "Into the Breach", status: "downloaded", filePath: humbleDir, executablePath: "Breach.exe" }],
});
summary.push("itch.io : Celeste installé ; Humble : Into the Breach installé");

// ---------------------------------------------------------------------------
// Amazon Games app (SQLite), EA app (dossiers), Riot (métadonnées), Ubisoft (configurations)
// ---------------------------------------------------------------------------
{
  const dbPath = p("AppData", "Local", "Amazon Games", "Data", "Games", "Sql", "GameInstallInfo.sqlite");
  mkdirSync(join(dbPath, ".."), { recursive: true });
  const db = new Database(dbPath);
  db.exec("CREATE TABLE DbSet (Id TEXT, ProductTitle TEXT, InstallDirectory TEXT, Installed INTEGER)");
  db.prepare("INSERT INTO DbSet VALUES (?, ?, ?, 1)").run(
    "amzn1.adg.product.zzz-001",
    "Amazon Installed Game",
    p("Games", "Amazon Games", "Amazon Installed Game"),
  );
  db.close();
}
exe("Games/Amazon Games/Amazon Installed Game/AmazonGame.exe");

const eaDir = p("Program Files", "EA Games", "Battlefield 2042");
exe("Program Files/EA Games/Battlefield 2042/bf2042.exe");
w("Program Files/EA Games/Battlefield 2042/__Installer/installerdata.xml", "<DiPManifest><contentIDs><contentID>194908</contentID></contentIDs></DiPManifest>");

const riotDir = p("Games", "Riot Games", "VALORANT", "live");
exe("Games/Riot Games/Riot Client/RiotClientServices.exe");
exe("Games/Riot Games/VALORANT/live/VALORANT.exe");
w("ProgramData/Riot Games/Metadata/valorant.live/valorant.live.json", {
  product: "valorant",
  patchline: "live",
  product_install_full_path: riotDir,
});
summary.push("Amazon Games : Amazon Installed Game installé ; EA app : Battlefield 2042 installé ; Riot : VALORANT installé");

// Ubisoft : fichier `cache\configuration\configurations` (protobuf : id, 0, YAML).
const varint = (n) => {
  const out = [];
  while (n > 0x7f) {
    out.push((n & 0x7f) | 0x80);
    n >>= 7;
  }
  out.push(n);
  return out;
};
const ubiEntry = (id, yaml) => {
  const text = Buffer.from(yaml, "utf8");
  const inner = [...varint((1 << 3) | 0), ...varint(id), 0x10, 0x00, ...varint((3 << 3) | 2), ...varint(text.length), ...text];
  return Buffer.from([...varint((1 << 3) | 2), ...varint(inner.length), ...inner]);
};
const ubiRaw = Buffer.concat([
  ubiEntry(5595, "version: 2.0\nroot:\n  name: Trackmania\n  start_game:\n    online:\n      executables: []\nlocalizations: {}\n"),
  ubiEntry(
    635,
    'version: 2.0\nroot:\n  name: l1\n  start_game:\n    offline:\n      executables: []\nlocalizations:\n  default:\n    l1: "Assassin\'s Creed Unity"\n',
  ),
  // Jeu tiers (Steam) : ne doit pas être importé comme jeu Ubisoft.
  ubiEntry(5780, "version: 2.0\nroot:\n  name: Riders Republic\n  start_game:\n    steam:\n  third_party_platform:\n    name: Steam\n"),
]);
const ubiFile = p("Program Files (x86)", "Ubisoft", "Ubisoft Game Launcher", "cache", "configuration", "configurations");
mkdirSync(join(ubiFile, ".."), { recursive: true });
writeFileSync(ubiFile, ubiRaw);
summary.push("Ubisoft : Trackmania et Assassin's Creed Unity possédés (non installés), jeu tiers exclu");

// ---------------------------------------------------------------------------
// Résumé + lancement
// ---------------------------------------------------------------------------
console.log(`Bac à sable : ${dir}`);
for (const line of summary) console.log("  - " + line);
console.log("  Base séparée : _private/sandbox/library.db (aucune modification de la vraie bibliothèque).");

if (!launch) process.exit(0);

const appExe = join(process.env.LOCALAPPDATA ?? "", "Manette Launcher", "manette-launcher.exe");
if (!existsSync(appExe)) {
  console.error(`Application installée introuvable : ${appExe}`);
  console.error("Installe d'abord une version qui gère MANETTE_SANDBOX.");
  process.exit(1);
}
const env = { ...process.env, MANETTE_SANDBOX: dir };
if (cdp) env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=9222";
Bun.spawn([appExe], { env, stdio: ["ignore", "inherit", "inherit"], detached: true }).unref();
console.log(`Application lancée (${cdp ? "port 9222 ouvert" : "sans port de débogage"}).`);
