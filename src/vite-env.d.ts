/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Adresse du service de collecte, fournie au build (voir .env.example). */
  readonly VITE_SUPABASE_URL?: string;
  /** Clé publique du service de collecte, fournie au build. */
  readonly VITE_SUPABASE_ANON?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
