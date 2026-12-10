# Feuille de route — Manette Launcher

Idées validées, à faire dans l'ordre qu'on veut. Chaque ligne est un chantier indépendant.

## 1. Succès Steam

- Sources : `ISteamUserStats/GetPlayerAchievements` + `GetSchemaForGame` (icônes, noms, descriptions, rareté `percent`).
- Cache en base : `achievements(appid, api_name, name, desc, icon, hidden, unlocked_at, rarity)`.
- UI :
  - section « Succès » sur la fiche d'un jeu (débloqués / total, derniers obtenus, les plus rares) ;
  - bloc « X succès débloqués cette semaine » sur l'accueil ;
  - dans Stats : total par jeu et liste des succès les plus rares.
- Prérequis : clé Steam déjà configurée + steamid dérivé du compte connecté.

## 2. Attract mode (borne d'arcade)

- Après ~90 s sans input : diaporama cinématique (jaquette + logo + note + genre) en fondu sur la musique.
- N'importe quelle touche / manette ramène instantanément (sans changer d'écran).
- Doit respecter « réduire les animations » et se couper en jeu.

## 3. Heatmap d'activité — **livré** (sessions datées en base)

- Nouvelle table `sessions(game_id, store, started_at, seconds)` alimentée par le tracker.
- Écran Stats : calendrier de chaleur sur 12 mois, temps par semaine et par mois.
- Se remplit avec le temps ; migration : rien à importer (on part de maintenant).

## 4. Discord Rich Presence

- Afficher « Joue à <jeu> » sur Discord.
- Nécessite une application Discord (ID) créée à la main → friction, à faire en dernier.

## 5. Télémétrie d'usage (anonyme) — **livré** (usage + technique : WARP, WebView2, fps, parc, rétention)

- **Local d'abord** : compteurs persistés (lancements, écrans visités, fonctions utilisées, erreurs, version, OS), consultables et exportables dans un écran « Diagnostics ».
- **Aucune donnée personnelle** : pas de nom, pas de pseudo, pas de chemins de fichiers, pas de titres de jeux.
- Interrupteur dans les réglages, désactivé par défaut, avec un aperçu exact de ce qui est collecté.
- Envoi automatique : une fois par jour, signaux anonymes (DAU, version, écrans/actions utilisés, lancements, erreurs) vers des compteurs publics gratuits (`abacus.jasoncameron.dev`), sans compte ni backend.
- Rapport : `bun tools/telemetry-report.mjs [jours]` affiche les compteurs (actifs, lancements, écrans, actions, version).
- Réglage : Paramètres › Graphique › « Statistiques d'usage (anonymes) » ; détail dans Paramètres › Avancé › Diagnostics.

## Profil de joueur — **livré** (genres, part manette, progression, records)

- Rail « Mises à jour disponibles » (le flag `needsUpdate` existe déjà).
- Notification des nouveaux jeux gratuits.
- Toasts fermables (durée plus longue + fermeture manuelle).
- Matching IGDB plus souple pour les ~250 jeux sans fiche.
