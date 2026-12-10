# Confidentialité — Manette Launcher

## Ce que l'application ne collecte jamais

- Aucun nom, pseudo, adresse e-mail, identifiant Steam/Epic.
- Aucun chemin de fichier, nom de jeu, capture d'écran, historique de navigation.
- Aucune adresse IP stockée dans notre base, aucun identifiant matériel, aucune localisation.
- Aucune donnée transmise tant que le réglage « Statistiques d'usage (anonymes) » est décoché.

## Ce qui est collecté (si le réglage est actif)

Une fois par jour, un résumé **anonyme** :

| Donnée | Exemple | Utilité |
|---|---|---|
| Version de l'app | `1.4.0` | suivre les versions utilisées |
| Système | `Windows 10.0`, WebView2 `158.0…` | corréler les bugs d'affichage |
| Carte graphique (famille) | `NVIDIA`, `AMD`, `Intel`, `logiciel` | détecter le rendu logiciel |
| Réglages | qualité graphique, taille d'interface, langue, thème | choisir de bons réglages par défaut |
| Écrans et actions utilisés | `home`, `lib`, `search`, `dice` | savoir ce qui sert |
| Sessions et erreurs | nombre, temps de démarrage, chargement de la bibliothèque, FPS médian | améliorer les performances |
| Parc | nombre de jeux, nombre de magasins | prioriser les corrections |
| Rétention | jours depuis la première utilisation, nombre de jours actifs | comprendre l'usage dans le temps |
| Messages d'erreur | texte technique nettoyé (chemins remplacés) | corriger les plantages |

Ces données sont agrégées. L'identifiant d'installation (`install_id`) est **aléatoire**, ne contient aucune information sur la machine, et peut être réinitialisé en réinitialisant les réglages.

## Sous-traitant

Les données sont stockées dans **Supabase** (Postgres hébergé, offre gratuite). La clé utilisée par l'application est une clé « publishable » qui ne permet **que l'écriture**, jamais la lecture (Row Level Security).

## Désactivation

Paramètres › Affichage › Graphique › **« Statistiques d'usage (anonymes) »** : décocher coupe immédiatement tout envoi. Les compteurs locaux restent sur la machine.
