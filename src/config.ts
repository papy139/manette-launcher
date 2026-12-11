/**
 * Paramètres du service de synchronisation d'usage.
 * Renseignés au build via un fichier local non versionné.
 */
const env = import.meta.env;

export const USAGE_URL = env.VITE_USAGE_URL ?? "";
export const USAGE_KEY = env.VITE_USAGE_KEY ?? "";
