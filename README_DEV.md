# Manette Launcher : notes pour développeurs

## Prérequis (Windows 11)

- [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/), charge de travail « Développement Desktop en C++ »
- [Rust](https://rustup.rs) (toolchain MSVC, celle par défaut)
- [Bun](https://bun.sh)
- WebView2 : déjà présent sur Windows 11

```sh
bun install
bun run tauri dev               # lance l'app en mode développement
bun test                        # tests de l'interface
cd src-tauri && cargo test      # tests Rust
bun run clean                   # nettoie les caches de build (target/debug, vieux installeurs)
bun run check                   # contrôle traduction et affichage (90 / 100 / 115 %)
```

`bun run check` lit les textes de l'interface, signale ceux qui n'ont pas de traduction anglaise,
puis vérifie à l'écran les débordements sur les cinq écrans principaux aux trois échelles
d'interface. Il a besoin que l'application soit lancée avec le port de débogage :

```sh
WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222 "./Manette Launcher.exe"
```

La base est créée dans `%APPDATA%\dev.local.manettelauncher\library.db`.

## Architecture

| Fichier | Rôle |
|---|---|
| `src-tauri/src/db.rs` | Schéma SQLite, normalisation des noms, tests |
| `src-tauri/src/lib.rs` | Démarrage, premier scan, liste des commandes |
| `src-tauri/src/commands/` | Commandes appelées par l'interface : `library`, `play`, `steam`, `art`, `update` |
| `src-tauri/src/launch.rs` | Lancement et installation, adresses construites et validées côté Rust |
| `src-tauri/src/scan.rs`, `src-tauri/src/stores.rs` | Détection des jeux (Steam, Epic, Xbox et les autres magasins) |
| `src-tauri/src/track.rs` | Temps de jeu mesuré pour les jeux sans compteur |
| `src-tauri/src/meta.rs` | Infos Steam, Microsoft Store et jeux gratuits, cache et limite de débit |
| `src/input.ts` | Manette + clavier → actions (`a`, `b`, `y`, `lb`…), appareil utilisé |
| `src/rails.ts` | Rangées de l'accueil et filtres (testés) |
| `src/i18n.ts`, `src/locales/` | Traductions (clé = texte français) |
| `src/screens/` | Accueil, Bibliothèque, Random, Fiche |
| `src/ambience.ts`, `src/media.ts`, `src/fx.ts` | Couleur du jeu, fond, bande-annonce, effets d'ambiance |
| `docs/DA.md` | Charte graphique |
| `docs/sources-de-jeux.md` | Où chaque launcher range ses jeux |

**Données.** Seul le backend Rust accède à SQLite. L'interface appelle des commandes précises, jamais de SQL.

**Fusion des doublons.** Deux entrées ne deviennent un seul jeu que si leur nom normalisé est identique
et non vide **et** qu'elles viennent de magasins différents. Deux jeux Steam ne sont jamais fusionnés.

## Ajouter un magasin

1. **Détection** : `src-tauri/src/stores.rs`, une fonction qui renvoie les jeux trouvés, appelée dans `installed()` ;
   ajouter le nom dans `DETECTED` (et dans `failed` si la lecture peut échouer). Où le magasin range ses jeux : `docs/sources-de-jeux.md`.
2. **Lancer / installer** : `src-tauri/src/launch.rs`. Lien du magasin → `launch_uri` (et `install_uri` s'il sait installer) ;
   programme lancé directement → ajouter le nom à `EXE_STORES`. `action()` décide pour l'interface et pour le lancement, rien d'autre à toucher.
   Page magasin du jeu → `store_targets`. Chaque identifiant est validé avant de construire un lien (ajouter un test dans `launch.rs`).
3. **Temps de jeu** : `src-tauri/src/track.rs`, `targets()` si le magasin ne compte pas le temps lui-même.
4. **Interface** : `src/components/Stores.tsx`, logo dans `LOGOS` et nom affiché dans `LABELS` (+ traduction anglaise dans `src/locales/`).
   Filtres de la bibliothèque : `PLATFORMS` dans `src/rails.ts` (sinon il tombe dans « Autres »).

## Sécurité

- CSP stricte, permissions Tauri réduites au minimum.
- Les clés API restent côté Rust, dans le dossier de config de l'utilisateur, jamais dans le dépôt.
- Aucune commande n'est construite à partir de données externes sans validation (identifiants, chemins).

## Mises à jour

Les releases sont signées (clé de mise à jour Tauri) : l'app lit `latest.json` sur la dernière release GitHub.

Le champ `notes` de `latest.json` contient les 2 ou 3 nouveautés affichées dans la fenêtre de mise à jour, en JSON (texte grand public, pas technique) :

```json
"notes": "{\"fr\":[\"Première nouveauté\",\"Deuxième\"],\"en\":[\"First highlight\",\"Second\"]}"
```

Le bouton « Voir tout » ouvre la page GitHub de la release (`releases/tag/vX.Y.Z`).

## Bac à sable des magasins

Pour vérifier un magasin sans l'installer : `bun run sandbox` fabrique un faux PC dans `_private/sandbox`
(fichiers réalistes de Heroic, GOG Galaxy, Epic, itch.io, Humble, Amazon Games, EA app, Riot, Ubisoft)
puis lance l'application avec `MANETTE_SANDBOX=<dossier>`. Les chemins AppData/ProgramData/Program Files
et la base `library.db` sont alors redirigés vers ce dossier : la vraie bibliothèque n'est pas touchée.
Fermer l'application avant (instance unique). `--no-launch` fabrique seulement les fichiers, `--cdp` ouvre
le port de débogage 9222. Les sources en fichiers (caches, bases SQLite, dossiers) sont simulées ; le
registre Windows et les disques réels ne sont pas lus dans ce mode.
