# Manette Launcher : notes pour développeurs

## Prérequis (Windows 11)

- [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/), charge de travail « Développement Desktop en C++ »
- [Rust](https://rustup.rs) (toolchain MSVC, celle par défaut)
- [Bun](https://bun.sh)
- WebView2 : déjà présent sur Windows 11

```sh
bun install
bun run tauri:dev               # lance l'app en mode développement (tauri.dev.conf.json)
bun test                        # tests unitaires (logique, sans DOM)
cd src-tauri && cargo test      # tests Rust (les tests « machine réelle » sont #[ignore] : cargo test -- --ignored)
bun run clean                   # nettoie les caches de build (target/debug, vieux installeurs)
bun run check                   # contrôle traduction et affichage (90 / 100 / 115 %)
bun run sandbox                 # faux PC + app installée (voir plus bas)
```

`bun run check` lit les textes de l'interface, signale ceux qui n'ont pas de traduction anglaise,
puis vérifie à l'écran les débordements à 90 / 100 / 115 % d'échelle d'interface sur trois tailles de
fenêtre (1024×576, 1920×1080, maximisée) pour les sept écrans (accueil, bibliothèque, favoris, Random,
stats, fiche, paramètres — menu, « Avancé » et « Clés API »), la structure de la fiche (captures, au
moins quatre chiffres) et l'absence de texte français visible en mode anglais sur l'accueil, la barre
du haut et la légende (noms de jeux et données utilisateur exclus). Il échoue si un contrôle ne peut
pas s'exécuter (application non jointe, onboarding, écran non atteint, fiche non ouverte, anglais non
vérifié). Ne sont pas couverts : les autres surcouches (recherche, lecteur, confirmations, mise à
jour, clavier virtuel, roulette, bienvenue), les thèmes, le contraste et les tailles de police, ni les
autres écrans en anglais. Il a besoin que l'application soit lancée avec le port de débogage :

```powershell
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=9222"
& "$env:LOCALAPPDATA\Manette Launcher\manette-launcher.exe"
```

Le binaire s'appelle `manette-launcher.exe` : en développement
`src-tauri\target\debug\manette-launcher.exe`, installé
`%LOCALAPPDATA%\Manette Launcher\manette-launcher.exe`.

**Base de données.** En dev comme dans l'app installée, la base est
`%APPDATA%\dev.local.manettelauncher\library.db` : `tauri:dev` n'isole que le stockage WebView2
(`dataDirectory: "manette-dev"`), pas la base, qui reste partagée avec l'app installée. Pour
travailler sans toucher sa bibliothèque, utiliser le bac à sable (`MANETTE_SANDBOX`, ci-dessous).
L'instance unique n'est active qu'en release : en dev, deux instances peuvent cohabiter.

## Architecture

| Fichier | Rôle |
|---|---|
| `src-tauri/src/db.rs` | Schéma SQLite, normalisation des noms, tests |
| `src-tauri/src/lib.rs` | Démarrage, premier scan, liste des commandes |
| `src-tauri/src/commands/` | Commandes appelées par l'interface : `library`, `play`, `steam`, `itch`, `art`, `stats`, `update` |
| `src-tauri/src/launch.rs` | Lancement et installation, adresses construites et validées côté Rust |
| `src-tauri/src/scan.rs`, `src-tauri/src/stores.rs` | Détection des jeux (Steam, Epic, Xbox et les autres magasins) |
| `src-tauri/src/gog.rs`, `heroic.rs`, `itch.rs` | Bibliothèques possédées : base GOG Galaxy, caches Heroic, API itch.io |
| `src-tauri/src/achievements.rs` | Succès Steam : synchronisation et cache `ach_*` |
| `src-tauri/src/steamapi.rs`, `sgdb.rs` | API Steam et SteamGridDB, clés chiffrées (DPAPI) |
| `src-tauri/src/owner.rs`, `paths.rs` | Contrôle du propriétaire des exécutables, chemins et bac à sable |
| `src-tauri/src/track.rs` | Temps de jeu mesuré pour les jeux sans compteur |
| `src-tauri/src/meta.rs` | Infos Steam, Microsoft Store, IGDB et jeux gratuits, cache et limite de débit |
| `src/input.ts` | Manette + clavier → actions (`a`, `b`, `y`, `lb`…), appareil utilisé |
| `src/rails.ts` | Rangées de l'accueil et filtres (testés) |
| `src/i18n.ts`, `src/locales/` | Traductions (clé = texte français) |
| `src/screens/` | Accueil, Bibliothèque, Random, Stats, Fiche |
| `src/ambience.ts`, `src/media.ts`, `src/fx.ts` | Couleur du jeu, fond, bande-annonce, effets d'ambiance |
| `docs/DA.md` | Charte graphique |
| `docs/sources-de-jeux.md` | Où chaque launcher range ses jeux |
| `docs/mode-console.md` | Mode console : état actuel et pistes |

**Données.** Seul le backend Rust accède à SQLite. L'interface appelle des commandes précises, jamais de SQL.

**Fusion des doublons.** Deux entrées ne deviennent un seul jeu que si leur nom normalisé est identique
et non vide **et** qu'elles viennent de magasins différents. Deux jeux Steam ne sont jamais fusionnés.

**Scan de la bibliothèque.** Un seul chemin : `refresh()` (`commands/library.rs`), sérialisé par un verrou,
appelé par le thread de démarrage (`first_scan`) et par `rescan` (retour de fenêtre, au plus une fois toutes
les 30 s). Il collecte (`collect_scan` → `scan::steam_installed`, `scan::epic_installed`, `stores::installed`,
`stores::disk_games`…), applique (`apply_scan`) puis conserve un `ScanOutcome` : un rapport par source
(`complete`, `unavailable`, `partial`, `error`), les avertissements et l'erreur éventuelle. `rescan` renvoie ce
rapport ; `scan_last` relit celui du démarrage ; l'interface signale par un toast les sources `partial`/`error`
(les avertissements vont dans la console).

Une source `partial` ou `error` interdit le balayage `installed = 0` des magasins concernés et le nettoyage
des jeux disparus ; une source `unavailable` (magasin non installé) reste balayable. Le nettoyage est aussi
ignoré si le scan disque est incomplet (budget de 8 s, plafond de fichiers, lecture en échec) ou si les jeux
ajoutés à la main n'ont pas pu être mis à jour. Le journal `installations.jsonl` du nouveau client Epic ne
donne que l'`artifactId` : il est rapproché de l'`appName` (bibliothèque locale, puis catalogue) pour le
lancement, la fiche et la possession ; un ancien `artifactId` déjà en base est remplacé sans doublon.

## Ajouter un magasin

1. **Détection** : `src-tauri/src/stores.rs`, une fonction qui renvoie les jeux trouvés et un `SourceReport`
   (`complete` / `unavailable` / `partial` / `error`), appelée dans `installed()` ;
   ajouter le nom dans `DETECTED` (chaque magasin de `DETECTED` doit avoir un rapport ; sans sous-détecteur
   présent, il est `unavailable`). Où le magasin range ses jeux : `docs/sources-de-jeux.md`.
   Pour une bibliothèque **possédée** (non installée) : un module dédié comme `gog.rs`, `heroic.rs` ou `itch.rs`,
   appelé dans `collect_scan` / `apply_scan` (`src-tauri/src/commands/library.rs`) via `scan::sync_owned`.
   Une nouvelle source de jaquette doit aussi être ajoutée à la liste blanche d'hôtes de la CSP
   (`src-tauri/tauri.conf.json`) et validée côté Rust (voir `heroic.rs`).
2. **Lancer / installer** : `src-tauri/src/launch.rs`. Lien du magasin → `launch_uri` (et `install_uri` s'il sait installer) ;
   programme lancé directement → ajouter le nom à `EXE_STORES`. `action()` décide pour l'interface et pour le lancement, rien d'autre à toucher.
   Page magasin du jeu → `store_targets`. Chaque identifiant est validé avant de construire un lien (ajouter un test dans `launch.rs`).
3. **Temps de jeu** : `src-tauri/src/track.rs`, `targets()` si le magasin ne compte pas le temps lui-même.
4. **Interface** : `src/components/Stores.tsx`, logo dans `LOGOS` et nom affiché dans `LABELS` (+ traduction anglaise dans `src/locales/`).
   Les filtres par magasin de la bibliothèque lisent les magasins présents dans les jeux (`storeCounts`, `src/rails.ts`) :
   un nouveau magasin y apparaît dès qu'il est détecté.

## Sécurité

- CSP restrictive (à l'exception de `style-src 'unsafe-inline'`), permissions Tauri réduites au minimum ; détail dans `SECURITY.md`.
- Les clés API (Steam, IGDB, SteamGridDB, itch.io) sont saisies dans l'interface, transitent par l'IPC et sont
  stockées chiffrées (DPAPI) dans la table `settings` de `library.db` ; elles ne sont jamais renvoyées en clair
  à la WebView ni versionnées.
- Aucune commande n'est construite à partir de données externes sans validation (identifiants, chemins) ; avant de
  lancer un exécutable, le propriétaire du fichier est contrôlé (`owner.rs`).

## Mises à jour

Les mises à jour sont signées par la clé Tauri : l'app lit `latest.json` sur la dernière release GitHub et
vérifie la signature avant d'installer. L'installateur Windows initial n'est pas signé Authenticode
(voir `SECURITY.md`).

Le champ `notes` de `latest.json` contient les 2 ou 3 nouveautés affichées dans la fenêtre de mise à jour, en JSON (texte grand public, pas technique) :

```json
"notes": "{\"fr\":[\"Première nouveauté\",\"Deuxième\"],\"en\":[\"First highlight\",\"Second\"]}"
```

Le bouton « Voir tout » ouvre la page GitHub de la release (`releases/tag/vX.Y.Z`).

## Publier une version

Procédure appliquée pour la 1.5.8. `bun run release` construit et signe l'installateur ; il ne génère ni
`latest.json`, ni le tag, ni la release GitHub : ces étapes sont manuelles.

1. **Version** : incrémenter dans `package.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`
   (entrée `manette-launcher`) et `src-tauri/tauri.conf.json`. Les quatre doivent porter le même numéro.
2. **Build signé** : définir `TAURI_SIGNING_PRIVATE_KEY` avec le contenu de la clé locale
   `~/.tauri/manette-launcher.key` (absente du dépôt), puis lancer `bun run release` (et non
   `tauri build` directement : le script applique la configuration de build et contrôle le bundle) :

   ```powershell
   $env:TAURI_SIGNING_PRIVATE_KEY = Get-Content "$env:USERPROFILE\.tauri\manette-launcher.key" -Raw
   bun run release
   ```

   Le résultat est dans `src-tauri/target/release/bundle/nsis/`.
3. **Artefacts** : renommer l'installateur et sa signature de `Manette Launcher_<v>_x64-setup.exe`
   en `Manette.Launcher_<v>_x64-setup.exe` (et `.sig`), le nom publié attendu par `README.md` et
   `latest.json`.
4. **Manifeste** : créer `latest.json` à côté des artefacts. `signature` est le contenu du `.sig`,
   `url` pointe vers l'asset renommé de `v<v>`, `notes` est une chaîne JSON avec les textes fr/en :

   ```json
   {
     "version": "1.5.8",
     "notes": "{\"fr\":[\"Première nouveauté\",\"Deuxième\"],\"en\":[\"First highlight\",\"Second\"]}",
     "pub_date": "2026-12-14T14:43:14Z",
     "platforms": {
       "windows-x86_64": {
         "signature": "<contenu du .sig>",
         "url": "https://github.com/papy139/manette-launcher/releases/download/v1.5.8/Manette.Launcher_1.5.8_x64-setup.exe"
       }
     }
   }
   ```

5. **Tag et release** : taguer le commit `v<v>`, pousser le tag, puis publier la release avec le
   manifeste, l'installateur et sa signature :

   ```powershell
   git tag v1.5.8
   git push origin v1.5.8
   gh release create v1.5.8 --verify-tag --title "v1.5.8" --notes-file notes.md latest.json `
     Manette.Launcher_1.5.8_x64-setup.exe Manette.Launcher_1.5.8_x64-setup.exe.sig
   ```

   `notes.md` est le corps de la release GitHub (pour la 1.5.8 :
   `_private/release-1.5.8/notes.md`, non versionné). Vérifier ensuite que
   `releases/latest/download/latest.json` est accessible et que l'app d'une version précédente
   propose la mise à jour.

## Bac à sable des magasins

Pour vérifier un magasin sans l'installer : `bun run sandbox` fabrique un faux PC dans `_private/sandbox`
(fichiers réalistes de Heroic, GOG Galaxy, Epic, itch.io, Humble, Amazon Games, EA app, Riot, Ubisoft)
puis lance l'application **installée** avec `MANETTE_SANDBOX=<dossier>`. Les chemins
AppData/ProgramData/Program Files et la base `library.db` sont alors redirigés vers ce dossier : la
vraie bibliothèque n'est pas touchée. Le script exige l'app installée
(`%LOCALAPPDATA%\Manette Launcher\manette-launcher.exe`), pas le binaire de dev ; fermer l'app
installée avant (l'instance unique n'existe qu'en release). `--no-launch` fabrique seulement les
fichiers, `--cdp` ouvre le port de débogage 9222. La détection ignore le registre de désinstallation et
les disques réels, mais le lancement Steam, l'ouverture des pages (schémas d'URI), la détection des jeux
en cours et l'autostart lisent la machine réelle ; le stockage WebView2 n'est pas réinitialisé. Steam,
Xbox, Battle.net, Rockstar et Legacy Games ne sont pas simulés.
