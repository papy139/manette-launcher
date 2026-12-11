/**
 * Paramètres du service de synchronisation d'usage.
 * Renseignés au build via un fichier local non versionné.
 *
 * Accès statique uniquement : `const env = import.meta.env` ferait inliner TOUTES
 * les variables VITE_* présentes au build, y compris des secrets locaux.
 */
export const USAGE_URL = import.meta.env.VITE_USAGE_URL ?? "";
export const USAGE_KEY = import.meta.env.VITE_USAGE_KEY ?? "";
