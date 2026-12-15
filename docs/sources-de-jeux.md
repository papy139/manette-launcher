# Détection automatique des jeux (Windows)

Objectif : l'app trouve toute seule les jeux du PC, sans export manuel, pour marcher chez
n'importe qui. Documentation mise à jour le 15/12/2026 (sources en bas).

Conventions de la colonne « Confiance » : **vérifié sur le PC de test** = constaté sur la machine
de développement (seuls les magasins qui y sont installés peuvent l'être) ; **fixtures + bac à
sable** = exercé par les tests unitaires et/ou le faux PC de `bun run sandbox` (`MANETTE_SANDBOX`),
sans installation réelle ; **documenté** = format décrit par des sources publiques ou des clients
tiers, pas encore exercé.

## Ce que chaque launcher laisse sur le disque

| Source | Jeux installés | Jeux possédés non installés | Temps de jeu / dernière partie | Lancement et installation | Effort | Confiance |
|---|---|---|---|---|---|---|
| **Steam** | `libraryfolders.vdf` + `appmanifest_*.acf` (crate `steamlocate` 2.1.1, maintenue) | Ceux déjà lancés : `localconfig.vdf`. Liste complète : API Web `GetOwnedGames` (clé Steam + détails de jeux publics), en option | `localconfig.vdf` : `Playtime` **en minutes**, `LastPlayed` en secondes depuis 1970 ; l'API fournit aussi `playtime_forever` et `rtime_last_played` | `steam://rungameid/<appid>` ; installation `steam://install/<appid>` | Facile | Vérifié sur le PC de test (installés et possédés via l'API) |
| **Epic** | `Manifests\*.item` et `import-scan\v1-items`, plus `installations.jsonl` du nouveau client ; dossier via `HKCU\Software\Epic Games\EpicGamesLauncher\AppDataPath`, repli `C:\ProgramData\Epic\EpicGamesLauncher\Data` ; Heroic `legendaryConfig\legendary\installed.json` | `cache\prod\account\*\library-cache.json` (repli `Catalog\catcache.bin`) ; Heroic `store_cache\legendary_library.json`. Connexion OAuth façon Legendary : piste non implémentée | Non en local : l'app mesure elle-même | `com.epicgames.launcher://apps/<namespace>:<catalogue>:<app>` (ou `<AppName>` seul) ; lancement et installation via le client Epic | Facile | Vérifié sur le PC de test (installés et cache possédé) ; fixtures + bac à sable (Epic et import Heroic) |
| **Ubisoft Connect** | Entrées de désinstallation `Uplay Install <id>` (c'est la source des jeux installés) | Cache local du lanceur : `cache\configuration\configurations` (protobuf + YAML, dossier donné par `InstallDir` du registre, ou `Program Files` en bac à sable) ; le cache `cache\ownership` n'est pas lu | Non ; l'app le mesure | `uplay://launch/<id>/0` ; installation `uplay://install/<id>` | Moyen | Possédés vérifiés sur le PC de test ; installés non testés (aucun jeu installé) ; parseur du cache couvert par un test unitaire |
| **GOG** | Registre `HKLM\SOFTWARE\WOW6432Node\GOG.com\Games` + entrées de désinstallation d'éditeur « GOG.com » (installeurs hors ligne) + `goggame-<id>.info` pour le vrai nom ; Heroic `gog_store\installed.json` | Base GOG Galaxy `%PROGRAMDATA%\GOG.com\Galaxy\storage\galaxy-2.0.db` : `gog_*` de `LibraryReleases`, titres via `GamePieces`/`GamePieceTypes` (`title`, `originalTitle`), filtres DLC (`isDlc`), invisible (`isVisibleInLibrary`) et masqué (`UserReleaseProperties.isHidden`), `steam_*` exclus ; caches Heroic `store_cache\gog_library.json` (hors `gog-redist`). Lecture directe, instantané SQLite puis copie si Galaxy verrouille la base | Non ; l'app le mesure | Exécutable détecté (installé) ; `goggalaxy://openGameView/<id>` ouvre la fiche Galaxy pour installer | Moyen | Fixtures + bac à sable (Galaxy, Heroic) ; `.info` testé en unité ; registre non testé sur une installation réelle (GOG absent) |
| **Amazon Games** | `GameInstallInfo.sqlite` (lecture patiente puis copie si verrouillée) ; Heroic `nile_config\nile\installed.json` (titres via `nile_library.json`) | Caches Heroic `store_cache\nile_library.json` | Non ; l'app le mesure | `amazon-games://play/<id>` ; un jeu installé par Heroic s'ouvre par `heroic://launch?appName=…&runner=nile` ; installation depuis l'app non prise en charge | Facile | Fixtures + bac à sable ; non testé sur une installation réelle (Amazon absent) |
| **Xbox / Microsoft Store** | Registre `HKLM\SOFTWARE\Microsoft\GamingServices\PackageRepository\Root` + `AppxManifest.xml` / `MicrosoftGame.config`, dossier réel via `X:\XboxGames` | Non (aucune source locale de possession ; la bibliothèque Game Pass n'est pas lue) | Non ; l'app le mesure | `shell:AppsFolder\<AUMID>` ; installation non prise en charge | Moyen à difficile | Vérifié sur le PC de test ; pas de fixture dans le bac à sable |
| **Battle.net** | Registre `HKLM\SOFTWARE\WOW6432Node\Blizzard Entertainment\<jeu>` (ou `HKLM\SOFTWARE\Blizzard Entertainment`) : `InstallPath` / `GamePath` / `InstallLocation` ; **et** entrées de désinstallation « Blizzard Uninstaller » | Non (aucune source locale de possession) | Non ; l'app le mesure | Exécutable détecté, ou page du magasin ; installation non prise en charge | Moyen | Documenté, non testé sur une installation réelle (Battle.net absent) ; filtre des sous-clés testé en unité |
| **Riot** | `C:\ProgramData\Riot Games\Metadata\<produit>.<patchline>\*.json` **et** entrées de désinstallation « Riot Game … » | Non (aucune source locale de possession) | Non ; l'app le mesure | `RiotClientServices.exe --launch-product=… --launch-patchline=…` ; installation non prise en charge | Moyen | Fixtures + bac à sable ; non testé sur une installation réelle (Riot absent) |
| **EA app** | Dossiers `Program Files\EA Games\<jeu>\__Installer\installerdata.xml` **et** entrées de désinstallation (`Electronic Arts`, `EAInstaller`) | Non : le cache de possession `IS` (`C:\ProgramData\EA Desktop\<id>\IS`) est chiffré et n'est pas lu | Non ; l'app le mesure | Exécutable détecté, ou `origin2://` pour la page du magasin ; installation non prise en charge | Moyen | Fixtures + bac à sable ; lecture des `contentID` testée en unité ; non testé sur une installation réelle (aucun jeu EA installé) |
| **Rockstar, Legacy Games** | Entrées de désinstallation (`Publisher` = « Rockstar Games » / « Legacy Games ») | Non (aucune source locale de possession) | Non ; l'app le mesure | Exécutable détecté ; installation non prise en charge | Facile | Documenté, non testé sur une installation réelle ; classification testée en unité pour Legacy Games |
| **itch.io** | `%APPDATA%\itch\db\butler.db` (lecture sur copie si verrouillée) | API serveur `https://api.itch.io/profile/owned-keys` avec la clé API personnelle (menu Clés API) ; jeux `classification=game` uniquement, lecture de toutes les pages, sans doublons | Non ; l'app le mesure | Exécutable détecté ; installation non prise en charge | Moyen | Installés : fixtures + bac à sable ; possédés : parsing de l'API testé en unité, pas testé avec une vraie clé (itch.io absent) |
| **Humble** | `%APPDATA%\Humble App\config.json` (statuts `downloaded` / `installed`, exécutable déclaré ou meilleur `.exe` du dossier) | Non | Non ; l'app le mesure | Exécutable détecté ; installation non prise en charge | Facile | Fixtures + bac à sable ; parseur testé en unité ; non testé sur une installation réelle (Humble absent) |
| **Heroic** | `legendaryConfig\legendary\installed.json`, `gog_store\installed.json`, `nile_config\nile\installed.json`, `sideload_apps\library.json` (un jeu GOG installé par Heroic est classé GOG si un exécutable est trouvé, sinon Heroic) | Caches `store_cache\legendary_library.json` (objet `library`), `gog_library.json` (objet `games`), `nile_library.json` (objet `library`) ; DLC Epic et `gog-redist` exclus | Non ; l'app le mesure | `heroic://launch?appName=<app>&runner=…` (`legendary`, `gog`, `nile` ou `sideload`) pour un jeu installé ; installation non prise en charge | Moyen | Fixtures + bac à sable ; tests unitaires ; non testé avec Heroic réel (absent) |
| **Dossier / ajout manuel** | Dossiers « Jeux », « Games », « Mes jeux »… sur les disques + ajout manuel d'un exécutable | — | L'app le mesure | Exécutable ; installation non prise en charge | Facile | Vérifié sur le PC de test |

## Points d'attention

- **Epic** : un manifest dont `MainGameAppName` ne correspond pas à `AppName`, ou marqué
  `bIsIncompleteInstall`, est un DLC ou une installation en cours. Le nouveau client tient son
  journal dans `installations.jsonl`, qui ne donne que l'`artifactId` : l'app le rapproche de
  l'`appName` (bibliothèque locale, puis catalogue) pour le lancement et la fiche. Le cache local
  `library-cache.json` peut être incomplet hors connexion.
- **Les jeux possédés jamais lancés** ne sont visibles qu'avec l'API Steam (clé facultative ; le
  profil doit exposer les détails de jeux). Sans elle, l'app montre les jeux installés et ceux
  déjà lancés.
- **Niveau manette pour tout le monde** : la page magasin Steam indique « prise en charge complète »
  ou « partielle » des manettes. Ça remplit le niveau automatiquement, et les notes personnelles
  de l'app le remplacent quand elles existent.
- **Temps de jeu** : Steam fournit le temps et la dernière partie, y compris pour des jeux possédés
  non installés via l'API ; pour les autres magasins, l'app mesure elle-même les jeux installés
  qu'elle voit tourner.
- **Scan incomplet** : chaque source rend un état (lue, absente, partielle, en erreur). La recherche
  dans les dossiers « Jeux » est bornée à 8 secondes et à des plafonds de fichiers. Si une source est
  partielle ou en erreur (registre de désinstallation, cache d'un magasin, lecteur ou dossier
  illisible, budget ou plafond dépassé), l'app **n'efface pas** l'état « installé » des jeux de ce
  magasin et **ignore le nettoyage** des jeux disparus pour ce passage : on ne conclut jamais qu'un
  jeu a disparu sur un scan incomplet. Une source absente (magasin non installé) est considérée
  comme lue. Le rapport est renvoyé à l'interface, qui signale les sources incomplètes.
- **Bases clients** : Amazon et itch.io sont lus sur une copie s'ils sont verrouillés ; la base
  GOG Galaxy est lue en lecture seule, avec un instantané SQLite puis une copie en dernier recours.
  Aucune de ces bases n'est écrite par l'app.
- **Imports possédés** : Heroic doit avoir été connecté et sa bibliothèque rafraîchie ; GOG Galaxy
  doit avoir sa base locale ; Epic doit avoir son cache ; itch.io exige une clé API. Ces imports
  **ne font qu'ajouter** : un jeu retiré d'un cache ou d'un compte n'est pas retiré de la
  bibliothèque par un scan.
- **Pas de source locale de possession** pour Battle.net, Riot, Rockstar et Xbox / Microsoft Store ;
  côté EA app, le cache `IS` est chiffré ; côté Ubisoft, le cache `ownership` n'est pas lu.
- La crate `game-scanner` couvre plusieurs launchers, mais sa dernière version date de 2022 :
  elle sert d'exemple de code, pas de dépendance.

## État des lieux

Implémenté et détecté aujourd'hui :

- **installés** : Steam, Epic, Ubisoft Connect, GOG, EA app, Battle.net, Rockstar, Amazon Games,
  Riot, Xbox / Microsoft Store, itch.io, Heroic, Humble, Legacy Games, plus les jeux des dossiers
  « Jeux » et les ajouts manuels ;
- **possédés non installés** : Steam (API), Epic (cache local et Heroic), Ubisoft Connect, itch.io
  (clé API), GOG (GOG Galaxy et Heroic), Amazon Games (Heroic).

Pistes non retenues pour l'instant : énumération des paquets AppX par l'API WinRT (le registre
`GamingServices` suffit et évite une dépendance lourde), import d'une bibliothèque d'un autre
gestionnaire de jeux (format binaire propriétaire).

Pour vérifier un magasin sans l'installer : `bun run sandbox` fabrique un faux PC et lance l'app
avec `MANETTE_SANDBOX` (voir `README_DEV.md`). Il simule les sources en fichiers (Heroic, GOG
Galaxy, Epic, itch.io, Humble, Amazon, EA, Riot, Ubisoft), pas le registre Windows, les disques
réels, ni Steam, Xbox, Battle.net, Rockstar ou Legacy Games.

## Sources

- steamlocate : https://docs.rs/steamlocate/latest/steamlocate/
- keyvalues-parser (VDF) : https://crates.io/crates/keyvalues-parser
- Legendary (Epic) : https://github.com/derrod/legendary/blob/master/legendary/models/egl.py
- game-scanner (exemples Epic, Battle.net, Riot) : https://docs.rs/crate/game-scanner/1.1.0/source/
- EA Desktop (GameFinder, cache `IS` chiffré) : https://github.com/erri120/GameFinder/wiki/EA-Desktop
- Heroic Games Launcher (caches `store_cache`, `legendaryConfig`, `gog_store`, `nile_config`, `sideload_apps`) : https://github.com/Heroic-Games-Launcher/HeroicGamesLauncher
- API serveur itch.io (`profile/owned-keys`) : https://itch.io/docs/api/serverside
