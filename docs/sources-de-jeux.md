# Détection automatique des jeux (Windows)

Objectif : l'app trouve toute seule les jeux du PC, sans export manuel, pour marcher chez
n'importe qui. Recherche du 30/11/2026 (sources en bas). « Vérifié » = constaté sur ce PC
ou dans le code source d'un projet reconnu ; « probable » = sources secondaires, à tester.

## Ce que chaque launcher laisse sur le disque

| Source | Jeux installés | Jeux possédés non installés | Temps de jeu / dernière partie | Lancement | Effort | Confiance |
|---|---|---|---|---|---|---|
| **Steam** | `libraryfolders.vdf` + `appmanifest_*.acf` (crate `steamlocate` 2.1.1, maintenue) | Ceux déjà lancés : `localconfig.vdf`. Liste complète : API Web `GetOwnedGames` (clé + profil public), en option | `localconfig.vdf` : `Playtime` **en minutes**, `LastPlayed` en secondes depuis 1970 | `steam://rungameid/<appid>` | Facile | Vérifié (temps identique à celui de Playnite sur un PC de test) |
| **Epic** | `C:\ProgramData\Epic\EpicGamesLauncher\Data\Manifests\*.item` (JSON) | Non fiable hors connexion (`catcache.bin` absent ici). Sinon connexion OAuth comme Legendary | Pas en local : on mesurera nous-mêmes | `com.epicgames.launcher://apps/<AppName>?action=launch&silent=true` | Facile | Installés : vérifié. URI : probable, à tester |
| **Ubisoft Connect** | Registre `HKLM\SOFTWARE\WOW6432Node\Ubisoft\Launcher\Installs\<id>` | Cache local (protobuf + YAML) | Non | `uplay://launch/<id>` (variante `/0` à tester) | Moyen | Code Playnite lu |
| **GOG** | Registre (éditeur « GOG.com ») + `goggame-<id>.info` | Base Galaxy (SQLite), partiel | Non | `goggalaxy://openGameView/<id>` ou exécutable | Moyen | Code Playnite lu |
| **Amazon Games** | `GameInstallInfo.sqlite` | Non | Non | `amazon-games://play/<id>` | Facile | Code Playnite lu |
| **Xbox / Microsoft Store** | Paquets AppX | Non | Non | `shell:AppsFolder\<AUMID>` | Moyen à difficile | Probable |
| **Battle.net, EA app, Riot, itch.io** | Possible mais formats binaires ou peu documentés | Non | Non | À vérifier | Difficile | Faible |
| **Playnite** (secours) | Bibliothèque `%APPDATA%\Playnite\library\*.db`, format **LiteDB v4** | Tout ce que Playnite connaît | Oui (`Playtime` en secondes, `LastActivity`) | via le GameId | Moyen | Format probable (DLL LiteDB 4.1.4), en-tête non lu |

## Points d'attention

- **Playnite verrouille sa base** tant qu'il tourne. Pour l'importer : demander de fermer Playnite,
  **copier** les fichiers, lire la copie, ne jamais toucher l'original. Il n'existe pas de crate Rust
  pour LiteDB. Deux options : un petit lecteur maison en lecture seule (400 à 600 lignes), ou un script
  PowerShell qui charge la DLL LiteDB de Playnite. La première évite d'exécuter du code tiers.
  Playnite 11 est en réécriture et son format est inconnu : vérifier `database.json` (`Version` = 4) et refuser le reste proprement.
- **Epic** : un manifest dont `MainGameAppName` est renseigné ou `bIsApplication` = false
  est un DLC ou une appli, pas un jeu.
- **Les 19 000 jeux gratuits jamais lancés** ne sont visibles qu'avec l'API Steam (clé facultative).
  Sans elle, l'app montre les jeux installés et ceux déjà lancés, c'est-à-dire ceux qui comptent.
- **Niveau manette pour tout le monde** : la page magasin Steam indique « prise en charge complète »
  ou « partielle » des manettes. Ça remplit le niveau automatiquement, et les notes perso (comme
  `data.js`) le remplacent quand elles existent.
- La crate `game-scanner` couvre plusieurs launchers, mais sa dernière version date de 2022 :
  elle sert d'exemple de code, pas de dépendance.

## Ordre de travail proposé

1. **Steam** (installés + déjà lancés, avec temps et date) et **Epic** (installés) : 90 % de l'usage.
2. Niveau manette automatique depuis Steam, et les notes perso stockées dans l'app (plus dans le dépôt).
3. **Import Playnite** en secours (migration unique), puis Ubisoft, GOG et Amazon.
4. En option : clé API Steam pour la liste complète, connexion Epic pour les non-installés.
5. Le reste (Battle.net, EA, Xbox, Riot, itch) si quelqu'un en a besoin.

## Sources

- steamlocate : https://docs.rs/steamlocate/latest/steamlocate/
- keyvalues-parser (VDF) : https://crates.io/crates/keyvalues-parser
- Legendary (Epic) : https://github.com/derrod/legendary/blob/master/legendary/models/egl.py
- game-scanner (exemples Epic, Battle.net, Riot) : https://docs.rs/crate/game-scanner/1.1.0/source/
- Extensions Playnite (Ubisoft, GOG, Amazon, Xbox, itch) : https://github.com/JosefNemec/PlayniteExtensions/tree/master/source/Libraries
- Modèle Game de Playnite : https://github.com/JosefNemec/Playnite/blob/master/source/PlayniteSDK/Models/Game.cs
- Base Playnite : https://github.com/JosefNemec/Playnite/blob/master/source/Playnite/Database/GameDatabase.cs
- EA Desktop (GameFinder) : https://github.com/erri120/GameFinder/wiki/EA-Desktop
