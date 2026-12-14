# Sécurité

## Signaler une vulnérabilité

Ouvre un **avis de sécurité privé** (onglet _Security_ → _Report a vulnerability_) plutôt qu'une issue publique. Merci de ne pas publier de détails avant correction.

## Ce que fait l'application

- **Interface isolée.** Aucun serveur local n'est lancé par l'application. L'interface tourne dans la WebView2 avec une CSP restrictive (`default-src 'self'`, hôtes d'images et de médias en liste blanche, `object-src`/`frame-src`/`base-uri` interdits ; seule exception : `style-src 'unsafe-inline'`). La navigation de la WebView est limitée à l'origine de l'app (`tauri.localhost`, et `localhost` en développement).
- **Permissions minimales.** `src-tauri/capabilities/default.json` n'accorde que la version, les événements, et l'état/le réglage du plein écran ; l'interface n'a ni accès shell ni accès fichiers génériques.
- **Liens et exécutables validés.** Les cibles de lancement et d'installation sont construites côté Rust après validation des identifiants (Steam, Epic, Ubisoft, Riot, Xbox, GOG, Heroic, Amazon) ; les lancements par exécutable exigent un chemin absolu vers un `.exe` existant (GOG, EA, Battle.net, Rockstar, Riot, itch.io, Humble, Legacy, Dossier, Manuel). L'ouverture de pages de magasin passe par une liste blanche de schémas (`http`, `https`, `steam`, `uplay`, `amazon-games`, `heroic`, `com.epicgames.launcher`, `ms-windows-store`, `goggalaxy`, `origin2`) et, hors `http`/`https`, par la présence d'un gestionnaire `URL Protocol` enregistré dans le registre Windows.
- **Propriétaire de l'exécutable.** Avant de lancer un programme par chemin, l'app vérifie le propriétaire du fichier (`src-tauri/src/owner.rs`) : le lancement est refusé si ce propriétaire est un autre compte Windows que l'utilisateur courant, hors comptes système et administrateurs (SYSTEM, SERVICE LOCAL, SERVICE RÉSEAU, Administrateurs, SID de service `S-1-5-80-*`). Portée : le propriétaire du seul exécutable, ni les ACL, ni les DLL chargées, ni les arguments, ni la signature du binaire ; seul le lancement par exécutable est concerné, pas les URI des magasins. Si le SID propriétaire n'est pas résolvable en compte existant, le contrôle laisse passer ; si le descripteur de sécurité est illisible, il bloque.
- **Clés API.** Les clés Steam, IGDB (ID et secret), SteamGridDB et itch.io sont saisies dans l'interface, transitent par l'IPC et sont stockées chiffrées avec DPAPI (portée utilisateur) dans la table `settings` de `library.db` ; elles ne sont jamais renvoyées en clair à la WebView ni versionnées. Elles sont envoyées uniquement au service concerné : `api.steampowered.com` (Steam), `id.twitch.tv` et `api.igdb.com` (IGDB), `www.steamgriddb.com`, `api.itch.io`. Aucun serveur du projet ne les reçoit.
- **Développement.** Le port de débogage 9222 peut être ouvert à la demande (`bun run sandbox --cdp`, ou en lançant l'app avec `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222`) ; il n'est pas exposé par défaut.

## Mises à jour

- L'app lit `latest.json` sur la dernière release GitHub (`releases/latest/download/latest.json`). Ce manifeste porte la signature minisign de l'installateur (champ `signature`) ; l'app vérifie cette signature avec la clé publique intégrée à `tauri.conf.json` avant d'installer.
- L'installateur NSIS initial n'est **pas** signé par un certificat Authenticode : Windows SmartScreen peut afficher un avertissement. Seules les mises à jour bénéficient de la vérification Tauri.
- La clé privée de signature reste locale (`~/.tauri/manette-launcher.key`), hors du dépôt.
