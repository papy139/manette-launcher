/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Adresse du service de synchronisation d'usage (fournie au build, non versionnée). */
  readonly VITE_USAGE_URL?: string;
  /** Clé publique d'écriture du service (fournie au build). */
  readonly VITE_USAGE_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
