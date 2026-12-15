# Feuille de route — Manette Launcher

Idées validées et chantiers indépendants. Dernière mise à jour : 15/12/2026.

## Livré

- **Succès Steam** : progression (débloqués / total, dernier succès) dans les chiffres de la fiche,
  synchronisée au démarrage avec la clé Steam (`ach_game`, `ach_item`, `ach_unlocked` ;
  `Achievements.tsx`). Un bloc sur l'accueil et une liste des plus rares dans Stats restent à faire :
  la commande `ach_state` (agrégats) existe côté Rust sans interface, et la rareté n'est pas
  récupérée.
- **Bibliothèque possédée** : Steam (API), Epic (cache local et Heroic), Ubisoft Connect, itch.io
  (clé API), GOG (GOG Galaxy et Heroic), Amazon Games (Heroic).
- **Bac à sable** des magasins (`bun run sandbox`, `MANETTE_SANDBOX`) et menu **Clés API**.
- **Fiabilité du scan (lot L1-1)** : rapport par source (lue / absente / partielle / erreur) renvoyé à
  l'interface ; un scan partiel ne remet plus `installed` à zéro ni ne nettoie les jeux disparus ;
  scan sérialisé et chemin unique démarrage/rescan ; Epic : `artifactId` rapproché de `appName` ;
  tests « machine réelle » isolés (`#[ignore]`).

## À faire

Chantiers de fond issus de l'audit d'architecture du 14/12/2026 (document de travail non versionné).
Les sections 1 et 2 étaient déjà dans la feuille de route ; les sections 3 à 5 viennent de l'audit.

### 1. Attract mode (borne d'arcade)

- Après ~90 s sans input : diaporama cinématique (jaquette + logo + note + genre) en fondu.
- N'importe quelle touche ramène instantanément.
- Respecte « réduire les animations ».

### 2. Discord Rich Presence

- Afficher « Joue à <jeu> » sur Discord (nécessite une application Discord).

### 3. Fiabilité du scan et observabilité

- Reste de L1 : identité stable (identifiant possédé + emplacement séparés), suppression non
  destructive (favoris, notes, art, temps conservés), registre unique des magasins ; imports possédés
  (Heroic, GOG, itch.io) réconciliés sans retirer un jeu sur une lecture partielle.
- Journal fichier, état de fraîcheur et de dernière erreur par source (le rapport de scan existe
  désormais côté interface).
- Modèle de données consolidé : type unique de jeu possédé, source de vérité du temps de jeu.

### 4. Outillage et sécurité

- Release reproductible (version, `latest.json`, tag, assets et publication scriptés) et CI complète
  (bac à sable, `check-ui`, build Tauri ; clippy et build web sont désormais dans la CI).
- Module de secrets dédié (DPAPI, migration unique, effacement) et contrôle du propriétaire
  d'exécutable durci.

### 5. Accessibilité

- Faire respecter « Réduire les animations » par les particules, les bandes-annonces et le diaporama
  de captures ; compléter rôles, labels et contraste.

## Backlog mineur

- Rail « Mises à jour disponibles » (aujourd'hui : l'indicateur « Mise à jour » sur la fiche et
  dans les faits).
- Notification des nouveaux jeux gratuits.
- Toasts fermables (aujourd'hui, ils s'effacent seuls).
- Matching IGDB plus souple pour les jeux sans fiche (aujourd'hui, le nom exact est exigé).
