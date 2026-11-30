# Manette Launcher

Une bibliothèque de jeux PC pensée pour le canapé : tout se fait à la manette, de loin, sur la télé.
Elle regroupe les jeux de tes launchers (Steam, Epic, puis les autres), met en avant ceux qui valent
le coup d'être lancés ce soir, et les lance.

> **État : en développement, pas encore utilisable pour jouer.** Il n'y a pas encore d'installeur,
> ni de détection automatique des jeux. Une première version téléchargeable (un `.exe` à installer,
> sans rien d'autre à préparer sur Windows 11) sera publiée dans les *Releases* de ce dépôt.

## Ce que ça fait (et ce qui arrive)

- [x] Base locale SQLite, fusion des jeux présents sur plusieurs magasins, cumul du temps de jeu
- [x] Navigation manette (API Gamepad) et clavier
- [x] Direction artistique « Néon arcade 2 » ([docs/DA.md](docs/DA.md))
- [x] Accueil : jeu en vedette, « Reprendre » et « Pour ce soir » (tirage du jour), le dé « Au hasard »
- [x] Bibliothèque : grille virtualisée (20 000 jeux sans ralentir), filtres
- [x] Fiche jeu : infos Steam, bande-annonce avec le son, captures, temps de jeu
- [x] Lancement des jeux Steam et Epic, page du magasin
- [x] Utilisable à la manette, au clavier et à la souris, indications adaptées à l'appareil utilisé
- [x] Effets d'ambiance propres à chaque jeu, sons d'interface, menu rapide
- [ ] **Détection automatique des jeux du PC**, sans export manuel ([docs/sources-de-jeux.md](docs/sources-de-jeux.md))
- [ ] Mode console : l'app passe en plein écran quand on allume la manette ([docs/mode-console.md](docs/mode-console.md))
- [ ] Suivi du temps de jeu, recherche, installeur Windows

## Pour les développeurs

Prérequis (Windows 11) :
- [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/), charge de travail « Développement Desktop en C++ » (nécessaire pour compiler Rust)
- [Rust](https://rustup.rs) (toolchain MSVC, celle par défaut)
- [Bun](https://bun.sh)
- WebView2 : déjà présent sur Windows 11

Rien d'autre (pas de Node, de Playwright ni de base de données à installer).

```sh
bun install
bun run tauri dev               # lance l'app en mode développement
bun test                        # tests de l'interface
cd src-tauri && cargo test      # tests Rust
```

La base est créée dans `%APPDATA%\dev.local.manettelauncher\library.db`.

**Import provisoire.** En attendant la détection automatique, l'app peut importer un export CSV de Playnite.
Dépose `game.csv` (et en option `data.js`, des notes perso) dans `%APPDATA%\dev.local.manettelauncher\seed\`,
puis supprime `library.db` pour relancer l'import.

## Commandes

| Manette | Clavier | Action |
|---|---|---|
| Croix / stick gauche | Flèches | Naviguer |
| A | Entrée | Valider / jouer |
| B | Échap, Retour arrière | Retour |
| Y | F | Fiche du jeu / filtres |
| X | / | Rechercher |
| LB / RB | Q / E | Onglet précédent / suivant |
| Start | M | Menu |

## Architecture

| Fichier | Rôle |
|---|---|
| `src-tauri/src/db.rs` | Schéma SQLite, normalisation des noms, import, tests |
| `src-tauri/src/lib.rs` | Démarrage, commandes appelées par l'interface |
| `src-tauri/src/launch.rs` | URI de lancement Steam / Epic, construites et validées côté Rust |
| `src-tauri/src/meta.rs` | Infos Steam (description, captures, bande-annonce), cache et limite de débit |
| `src/input.ts` | Manette + clavier → actions (`a`, `b`, `y`, `lb`…), appareil utilisé |
| `src/rails.ts` | Rangées de l'accueil et filtres (testés) |
| `src/screens/` | Accueil, Bibliothèque, Fiche |
| `src/ambience.ts`, `src/media.ts`, `src/fx.ts` | Couleur du jeu, fond, bande-annonce, effets d'ambiance |
| `docs/DA.md` | Charte graphique : couleurs, polices, formes, mouvement, composants |
| `docs/sources-de-jeux.md` | Où chaque launcher range ses jeux, et l'ordre de travail |

**Données.** Seul le backend Rust accède à SQLite (`rusqlite`). L'interface appelle des commandes précises
(`get_games`) : aucun accès SQL depuis la webview.

**Fusion des doublons.** Deux entrées ne deviennent un seul jeu que si leur nom normalisé (minuscules,
sans accents, `[a-z0-9]`) est identique et non vide **et** qu'elles viennent de magasins différents.
Deux jeux Steam ne sont jamais fusionnés (« !Dream » ≠ « DREAM »).

## Sécurité

- CSP stricte, permissions Tauri réduites au minimum (`core:default`).
- Les clés API (SteamGridDB, Steam Web) restent côté Rust, dans le dossier de config de l'utilisateur, jamais dans le dépôt.
- Aucune commande n'est construite à partir de données externes (noms de jeux, fichiers importés).
- Les notes perso sont lues comme du JSON, jamais exécutées.

## Licence

[MIT](LICENSE)
