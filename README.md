# Manette Launcher

Une bibliothèque de jeux PC pensée pour le canapé : tout se fait à la manette, de loin, sur la télé.
Elle regroupe les jeux de tes launchers (Steam, Epic, puis les autres), met en avant ceux qui valent
le coup d'être lancés ce soir, et les lance.

> **Version de test 0.1** : à essayer, pas encore finie.

## Télécharger et installer (Windows 10 / 11)

1. Ouvre la page [**Releases**](https://github.com/papy139/manette-launcher/releases/latest) et télécharge le fichier `…_x64-setup.exe`.
2. Lance-le. Windows affiche sans doute **« Windows a protégé votre ordinateur »** : l'installeur
   n'est pas signé (une signature coûte cher). Clique sur **Informations complémentaires**, puis **Exécuter quand même**.
3. Ouvre **Manette Launcher**. Rien d'autre à installer.

**Ce que fait cette version :**
- Elle trouve toute seule tes **jeux installés Steam et Epic**, et tous tes **jeux Steam déjà lancés**
  avec leur temps de jeu et ta dernière partie.
- En option (menu rapide, « Tous mes jeux Steam ») : avec ta clé API Steam gratuite, elle ajoute aussi
  les jeux que tu possèdes sans les avoir lancés. La clé reste sur ton PC.
- Elle les lance, montre leurs infos et leur bande-annonce.
- Elle se pilote à la manette (compatible Xbox), au clavier ou à la souris.

**Pas encore :**
- la recherche ;
- les autres launchers (Ubisoft, GOG…).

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
- [x] Détection automatique des jeux **installés** (Steam, Epic) et des jeux Steam **déjà lancés**, avec temps de jeu et dernière partie
- [x] Option clé API Steam : tous les jeux Steam possédés ([docs/sources-de-jeux.md](docs/sources-de-jeux.md))
- [ ] Autres launchers (Ubisoft, GOG, Amazon…)
- [ ] Mode console : l'app passe en plein écran quand on allume la manette ([docs/mode-console.md](docs/mode-console.md))
- [ ] Recherche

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
