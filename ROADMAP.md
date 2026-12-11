# Feuille de route — Manette Launcher

Idées validées, chantiers indépendants.

## 1. Succès Steam

- Sources : `ISteamUserStats/GetPlayerAchievements` + `GetSchemaForGame` (icônes, noms, descriptions, rareté).
- Cache en base : table `achievements(appid, api_name, name, desc, icon, hidden, unlocked_at, rarity)`.
- UI : section « Succès » sur la fiche, bloc sur l'accueil, liste des plus rares dans Stats.
- Prérequis : clé Steam déjà configurée.

## 2. Attract mode (borne d'arcade)

- Après ~90 s sans input : diaporama cinématique (jaquette + logo + note + genre) en fondu.
- N'importe quelle touche ramène instantanément.
- Respecte « réduire les animations ».

## 3. Discord Rich Presence

- Afficher « Joue à <jeu> » sur Discord (nécessite une application Discord).

## Backlog mineur

- Rail « Mises à jour disponibles ».
- Notification des nouveaux jeux gratuits.
- Toasts fermables.
- Matching IGDB plus souple pour les jeux sans fiche.
