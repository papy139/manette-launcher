/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_USAGE_URL?: string;
  readonly VITE_USAGE_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
