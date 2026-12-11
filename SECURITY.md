# Sécurité

## Signaler une vulnérabilité

Ouvre un **avis de sécurité privé** (onglet _Security_ → _Report a vulnerability_) plutôt qu'une issue publique. Merci de ne pas publier de détails avant correction.

## Ce que fait l'application

- Aucun serveur local exposé ; l'interface tourne dans la WebView2 avec une CSP restrictive.
- Les identifiants de plateformes (Steam, IGDB, SteamGridDB) sont chiffrés localement (DPAPI) et ne quittent jamais la machine.
- Les mises à jour sont vérifiées par signature avant installation.
