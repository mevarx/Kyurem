/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the Kyurem management API. Defaults to `/api`. */
  readonly VITE_KYUREM_API_BASE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
