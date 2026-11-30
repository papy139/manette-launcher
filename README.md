# Manette Launcher

Une bibliothèque de jeux PC pensée pour le canapé : tout se fait à la manette, de loin, sur la télé.
Elle regroupe les jeux de tes launchers (Steam, Epic, puis les autres), met en avant ceux qui valent
le coup d'être lancés ce soir, et les lance.

> Projet en cours de développement, Windows 11 pour l'instant.

## Ce que ça fait (et ce qui arrive)

- [x] Base locale SQLite, fusion des jeux présents sur plusieurs magasins, cumul du temps de jeu
- [x] Navigation manette (API Gamepad) et clavier
- [x] Direction artistique « Néon arcade 2 » ([docs/DA.md](docs/DA.md))
- [ ] Accueil en rails : Continuer, Pépites oubliées (tirage du jour), Coop canapé, Une soirée, Au hasard…
- [ ] Fiche jeu : bande-annonce avec le son en fond, captures, temps de jeu, dernière partie
- [ ] **Détection automatique des jeux du PC**, sans export manuel ([docs/sources-de-jeux.md](docs/sources-de-jeux.md))
- [ ] Mode console : l'app passe en plein écran quand on allume la manette ([docs/mode-console.md](docs/mode-console.md))
- [ ] Utilisable aussi à la souris et au clavier, indications adaptées à l'appareil utilisé
- [ ] Lancement des jeux, suivi du temps de jeu, installeur Windows

## Lancer le projet

Prérequis : [Rust](https://rustup.rs) (toolchain MSVC), [Bun](https://bun.sh), WebView2 (déjà présent sur Windows 11).

```sh
bun install
bun run tauri dev               # lance l'app en mode développement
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
| `src/input.ts` | Manette + clavier → actions (`nav:*`, `confirm`, `back`…) |
| `src/App.tsx` | Interface |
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
