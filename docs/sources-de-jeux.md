# Détection automatique des jeux (Windows)

Objectif : l'app trouve toute seule les jeux du PC, sans export manuel, pour marcher chez
n'importe qui. Documentation mise à jour le 11/12/2026 (sources en bas). « Vérifié » = constaté
sur le PC de test ; « documenté » = format décrit par des sources publiques ou des clients tiers,
mais pas encore exercé sur une machine où le magasin est installé.

## Ce que chaque launcher laisse sur le disque

| Source | Jeux installés | Jeux possédés non installés | Temps de jeu / dernière partie | Lancement | Effort | Confiance |
|---|---|---|---|---|---|---|
| **Steam** | `libraryfolders.vdf` + `appmanifest_*.acf` (crate `steamlocate` 2.1.1, maintenue) | Ceux déjà lancés : `localconfig.vdf`. Liste complète : API Web `GetOwnedGames` (clé + profil public), en option | `localconfig.vdf` : `Playtime` **en minutes**, `LastPlayed` en secondes depuis 1970 | `steam://rungameid/<appid>` | Facile | Vérifié (29 installés sur le PC de test) |
| **Epic** | `Manifests\*.item` **et** `import-scan\v1-items` (JSON), dossier trouvé via le registre `HKCU\Software\Epic Games\EpicGamesLauncher\AppDataPath`, repli `C:\ProgramData\Epic\EpicGamesLauncher\Data` | Non fiable hors connexion : le cache local ne liste pas toujours tout. Connexion OAuth comme Legendary en option | Pas en local : l'app mesure elle-même | `com.epicgames.launcher://apps/<AppName>?action=launch&silent=true` | Facile | Vérifié (5 installés, tous dans `import-scan`) |
| **Ubisoft Connect** | Entrées de désinstallation `Uplay Install <id>` (c'est la source des jeux installés) | Cache local du launcher (`Ubisoft\Launcher` → protobuf + YAML) | Non | `uplay://launch/<id>/0` | Moyen | Possédés vérifiés (3 sur le PC de test), installés non testés (aucun jeu installé) |
| **GOG** | Registre `GOG.com\Games` + entrées de désinstallation d'éditeur « GOG.com » (installeurs hors ligne) + `goggame-<id>.info` pour le vrai nom | Non : la base Galaxy (`galaxy-*.db`) n'est pas lue (elle ne donne pas les titres) | Non | `goggalaxy://openGameView/<id>` ou exécutable | Moyen | Registre et `.info` documentés, non testés ici (GOG absent) |
| **Amazon Games** | Base locale `GameInstallInfo.sqlite` (lecture avec patience puis copie si verrouillée) | Non | Non | `amazon-games://play/<identifiant produit>` | Facile | Documenté, non testé ici (Amazon absent) |
| **Xbox / Microsoft Store** | Registre `GamingServices\PackageRepository` + `AppxManifest.xml` / `MicrosoftGame.config`, dossier réel via `X:\XboxGames` | Non | Non | `shell:AppsFolder\<AUMID>` | Moyen à difficile | Vérifié (3 Xbox + 2 Microsoft Store) |
| **Battle.net** | Registre `HKLM\SOFTWARE\WOW6432Node\Blizzard Entertainment\<jeu>` (`InstallPath` / `GamePath`) **et** entrées de désinstallation « Blizzard Uninstaller » | Non | Non | exécutable détecté, ou page du magasin | Moyen | Documenté, non testé ici (Battle.net absent) ; filtre des sous-clés testé en unité |
| **Riot** | `C:\ProgramData\Riot Games\Metadata\<produit>.<patchline>\*.json` **et** entrées de désinstallation « Riot Game … » | Non | Non | `RiotClientServices.exe --launch-product=… --launch-patchline=…` | Moyen | Documenté, non testé ici (Riot absent) ; parseur testé en unité |
| **EA app** | Dossiers `Program Files\EA Games\<jeu>\__Installer\installerdata.xml` **et** entrées de désinstallation (`Electronic Arts`, `EAInstaller`) | Non | Non | exécutable détecté, ou `origin2://` | Moyen | Documenté, non testé ici (aucun jeu EA installé) ; lecture des `contentID` testée en unité |
| **Rockstar, Legacy Games** | Entrées de désinstallation (`Publisher` = « Rockstar Games » / « Legacy Games ») | Non | Non | exécutable détecté | Facile | Documenté, non testé ici |
| **itch.io, Humble, Heroic** | `butler.db` (itch, lecture sur copie si verrouillée), `config.json` (Humble), JSON de Heroic (legendary, GOG, sideload) | Non | Non | exécutable détecté, ou URI `heroic://` | Difficile | Documenté, non testé ici (aucun des trois installé) |
| **Dossier / ajout manuel** | Dossiers « Jeux », « Games », « Mes jeux »… sur les disques + ajout manuel d'un exécutable | — | — | exécutable | Facile | Vérifié |

## Points d'attention

- **Epic** : un manifest dont `MainGameAppName` ne correspond pas à `AppName`, ou marqué
  `bIsIncompleteInstall`, est un DLC ou une installation en cours.
- **Les 19 000 jeux gratuits jamais lancés** ne sont visibles qu'avec l'API Steam (clé facultative).
  Sans elle, l'app montre les jeux installés et ceux déjà lancés, c'est-à-dire ceux qui comptent.
- **Niveau manette pour tout le monde** : la page magasin Steam indique « prise en charge complète »
  ou « partielle » des manettes. Ça remplit le niveau automatiquement, et les notes personnelles
  de l'app le remplacent quand elles existent.
- **Budget de scan** : la recherche dans les dossiers « Jeux » est bornée à 8 secondes. Si le budget
  est dépassé, les jeux trouvés sont conservés **et le nettoyage des jeux disparus est ignoré** pour
  ce passage : on ne supprime jamais une entrée « trouvée sur le disque » sur un scan incomplet.
- **Une base client verrouillée** (Amazon, itch.io) est lue sur une copie, jamais modifiée.
- La crate `game-scanner` couvre plusieurs launchers, mais sa dernière version date de 2022 :
  elle sert d'exemple de code, pas de dépendance.

## État des lieux

Implémenté et détecté aujourd'hui : Steam, Epic, Ubisoft Connect, GOG, EA app, Battle.net,
Rockstar, Amazon Games, Riot, Xbox, itch.io, Heroic, Humble, Legacy Games, plus les jeux des
dossiers « Jeux » et les ajouts manuels.

Pistes non retenues pour l'instant : lecture de la base Galaxy pour les jeux GOG possédés
(elle ne fournit pas les titres), énumération des paquets AppX par l'API WinRT (le registre
`GamingServices` suffit et évite une dépendance lourde), import d'une bibliothèque d'un autre
gestionnaire de jeux (format binaire propriétaire).

## Sources

- steamlocate : https://docs.rs/steamlocate/latest/steamlocate/
- keyvalues-parser (VDF) : https://crates.io/crates/keyvalues-parser
- Legendary (Epic) : https://github.com/derrod/legendary/blob/master/legendary/models/egl.py
- game-scanner (exemples Epic, Battle.net, Riot) : https://docs.rs/crate/game-scanner/1.1.0/source/
- EA Desktop (GameFinder) : https://github.com/erri120/GameFinder/wiki/EA-Desktop
