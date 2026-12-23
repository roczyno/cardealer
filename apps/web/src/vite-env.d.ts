/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Absolute API origin for deployed builds. Unset in development: requests go through the Vite proxy. */
  readonly VITE_API_URL?: string;
  /** Sentry DSN for the web app. Unset turns error reporting off. */
  readonly VITE_SENTRY_DSN?: string;
  /** Release the web app's Sentry events are tagged with, e.g. the git commit. */
  readonly VITE_SENTRY_RELEASE?: string;
  /** Sentry environment, e.g. "production" or "preview". Defaults to the Vite mode. */
  readonly VITE_SENTRY_ENVIRONMENT?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
