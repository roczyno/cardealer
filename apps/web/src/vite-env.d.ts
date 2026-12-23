/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Absolute API origin for deployed builds. Unset in development: requests go through the Vite proxy. */
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
