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
```

La base est créée dans `%APPDATA%\dev.local.manettelauncher\library.db`.

**Import Playnite (optionnel).** Dépose `game.csv` (et en option `data.js`, des notes perso) dans
`%APPDATA%\dev.local.manettelauncher\seed\`, puis supprime `library.db` pour relancer l'import.

## Architecture

| Fichier | Rôle |
|---|---|
| `src-tauri/src/db.rs` | Schéma SQLite, normalisation des noms, import, tests |
| `src-tauri/src/lib.rs` | Démarrage, commandes appelées par l'interface |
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
