/**
 * Paramètres du service de collecte de statistiques.
 *
 * Les valeurs ne sont pas versionnées : elles sont fournies au build via un
 * fichier `.env.local` (ignoré par git) ou des variables d'environnement.
 * Voir `.env.example`.
 */
const env = import.meta.env;

export const SUPABASE_URL = env.VITE_SUPABASE_URL ?? "";
export const SUPABASE_ANON = env.VITE_SUPABASE_ANON ?? "";
