import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

// Captures the README's media (docs/media): the listing assistant screenshot and the live-bidding GIF.
//
//     pnpm --filter @cardealer/web media
//
// Runs its own API (NODE_ENV=test, so AI is the scriptable fake) and web server on API_PORT+4 / WEB_PORT+4,
// against a database `<DATABASE_URL name>_media` filled by the demo seed. Needs ffmpeg on the PATH (or FFMPEG).
const rootEnv = new URL("../../.env", import.meta.url);
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const apiPort = Number(process.env.API_PORT ?? 41000) + 4;
const webPort = Number(process.env.WEB_PORT ?? 41001) + 4;
const webOrigin = `http://localhost:${webPort}`;

function mediaDatabaseUrl(): string {
  const base = process.env.DATABASE_URL;
  if (!base) throw new Error("Set DATABASE_URL. Copy .env.example to .env at the repo root.");
  const url = new URL(base);
  url.pathname = `${url.pathname}_media`;
  return url.toString();
}

export default defineConfig({
  testDir: "./media",
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  timeout: 120_000,
  use: { baseURL: webOrigin, ...devices["Desktop Chrome"] },
  webServer: [
    {
      name: "api",
      command:
        "pnpm --filter @cardealer/api db:prepare && pnpm --filter @cardealer/api db:seed && pnpm --filter @cardealer/api start",
      url: `http://localhost:${apiPort}/api/v1/health/ready`,
      reuseExistingServer: false,
      timeout: 90_000,
      env: {
        NODE_ENV: "test",
        API_PORT: String(apiPort),
        DATABASE_URL: mediaDatabaseUrl(),
        CORS_ORIGINS: webOrigin,
        WEB_APP_URL: webOrigin,
        DISABLE_RATE_LIMITS: "true",
        PASSWORD_HASH_ROUNDS: "4",
        LOG_LEVEL: "warn",
      },
    },
    {
      name: "web",
      command: "pnpm --filter @cardealer/web dev",
      url: webOrigin,
      reuseExistingServer: false,
      timeout: 60_000,
      env: { API_PORT: String(apiPort), WEB_PORT: String(webPort) },
    },
  ],
});
