# Manette Launcher

Tous tes jeux PC au même endroit, à lancer depuis le canapé avec une manette.

L'app trouve toute seule tes jeux Steam, Epic, Xbox / Game Pass, Ubisoft Connect, GOG, EA app, Battle.net,
Rockstar, Amazon Games et Riot. Pour chaque jeu, tu vois sa fiche, sa bande-annonce et ton temps de jeu.
Tu le lances en appuyant sur A.

## Installer (Windows 10 / 11)

1. Va sur la page [Releases](https://github.com/papy139/manette-launcher/releases/latest) et télécharge le fichier `…_x64-setup.exe`.
2. Lance-le. Si Windows affiche « Windows a protégé votre ordinateur », clique sur
   « Informations complémentaires » puis « Exécuter quand même » (l'installeur n'est pas signé, une signature coûte cher).
3. C'est tout. À partir de la 0.3.0, l'app se met à jour toute seule.

## Ce qu'il y a dedans

- Accueil avec les jeux en cours et quelques idées pour ce soir.
- Bibliothèque avec tri (A→Z, dernière partie, temps de jeu…) et filtre par plateforme.
- Favoris, et recherche avec un clavier à l'écran.
- Onglet Random : une roulette choisit un jeu pour toi, avec des envies comme « Horreur », « Coop » ou « Une soirée ».
- Temps de jeu repris de Steam, et compté par l'app pour les jeux Epic.
- Avec ta clé API Steam (gratuite, optionnelle), tous tes jeux Steam, même ceux jamais lancés. La clé reste sur ton PC.
- Un jeu qui manque ? Tu peux l'ajouter à la main.
- Les jeux offerts en ce moment sur Epic Games et Steam, à récupérer en un appui.
- Un jeu qui t'encombre ? Tu le masques, il disparaît partout. Une option masque aussi les jeux pour adultes.
- Des options à activer si tu veux : jeux ajoutés récemment, pépites très bien notées, avis des joueurs, place prise sur le disque.
- Tri par note ou par taille, et l'app repère toute seule les jeux que tu viens d'installer.
- Thèmes de couleur, effets d'ambiance, sons, vibrations, profil avec avatar et pseudo.
- On peut éteindre ou mettre le PC en veille sans quitter le canapé.
- Ça marche à la manette (compatible Xbox), au clavier et à la souris.
- En français ou en anglais (Paramètres > Affichage > Langue).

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

**Import Playnite (optionnel).** L'app peut aussi importer un export CSV de Playnite.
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
| Start | M | Paramètres |
| Select / View | S | Couper le son |

## Architecture

| Fichier | Rôle |
|---|---|
| `src-tauri/src/db.rs` | Schéma SQLite, normalisation des noms, import, tests |
| `src-tauri/src/lib.rs` | Démarrage, commandes appelées par l'interface |
| `src-tauri/src/launch.rs` | URI de lancement Steam / Epic, construites et validées côté Rust |
| `src-tauri/src/scan.rs`, `src-tauri/src/stores.rs` | Détection des jeux Steam / Epic et des autres magasins |
| `src-tauri/src/track.rs` | Temps de jeu mesuré pour les jeux sans compteur |
| `src-tauri/src/meta.rs` | Infos Steam (description, captures, bande-annonce), cache et limite de débit |
| `src/input.ts` | Manette + clavier → actions (`a`, `b`, `y`, `lb`…), appareil utilisé |
| `src/rails.ts` | Rangées de l'accueil et filtres (testés) |
| `src/screens/` | Accueil, Bibliothèque, Random, Fiche |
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
