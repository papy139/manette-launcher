# Télémétrie — comment ça marche

## Principe

Deux canaux, tous deux **anonymes** et **désactivables** (Paramètres › Affichage › « Statistiques d'usage (anonymes) ») :

1. **Compteurs locaux** : toujours disponibles dans Paramètres › Avancé › Diagnostics (écrans visités, actions, lancements, erreurs). Rien ne sort.
2. **Envoi quotidien** :
   - **Supabase** : un résumé par jour et par installation (version, OS, écrans, actions, lancement, erreurs, temps de démarrage) + les derniers messages d'erreur nettoyés. C'est le canal principal pour les logs.
   - **Compteurs publics** (`abacus.jasoncameron.dev`) : un signal par jour (actif, version, lancements, écrans, actions). Aucune configuration, sert de filet de sécurité.

Aucune donnée personnelle : pas de pseudo, pas de chemin de fichier (nettoyés), pas de titre de jeu. `install_id` est un identifiant aléatoire créé au premier lancement.

## Mise en place de Supabase (une fois)

1. supabase.com → **New project** (nom `manette-launcher`, région Paris/Francfort, plan gratuit).
2. **SQL Editor** → coller le contenu de `supabase/schema.sql` → **Run**.
3. **Settings › API** → copier **Project URL** et la clé **anon public**.
4. Renseigner `src/config.ts` :
   ```ts
   export const SUPABASE_URL = "https://xxxx.supabase.co";
   export const SUPABASE_ANON = "eyJhbGciOi...";
   ```
5. Ajouter le domaine au CSP dans `src-tauri/tauri.conf.json` (`connect-src … https://xxxx.supabase.co;`).
6. Rebuild + publier.

## Où regarder les données

- **Table Editor** : tables `reports` (résumé quotidien) et `logs` (erreurs).
- **SQL Editor** : les vues `usage_daily`, `usage_screens`, `usage_actions`, `usage_versions` sont prêtes.
- Rapide sans Supabase : `bun tools/telemetry-report.mjs [jours]` (compteurs publics).

## Sécurité

- La clé anon est **publique par conception** : le RLS n'autorise que l'`INSERT` sur `reports` et `logs`, jamais la lecture.
- Risque résiduel assumé : quelqu'un pourrait insérer des lignes bidon (bruit), pas lire ni modifier les données.
