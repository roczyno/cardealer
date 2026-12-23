import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

// Ports and databases come from the repo-root .env (variables already set in the environment win).
const rootEnv = new URL("../../.env", import.meta.url);
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

// Playwright runs its own API and web servers, on ports next to the dev servers, so a running
// `pnpm dev` is never reused or disturbed.
const apiPort = Number(process.env.E2E_API_PORT ?? Number(process.env.API_PORT ?? 41000) + 2);
const webPort = Number(process.env.E2E_WEB_PORT ?? Number(process.env.WEB_PORT ?? 41001) + 2);
const webOrigin = `http://localhost:${webPort}`;

function e2eDatabaseUrl(): string {
  if (process.env.E2E_DATABASE_URL) return process.env.E2E_DATABASE_URL;
  const base = process.env.DATABASE_URL;
  if (!base) throw new Error("Set DATABASE_URL (or E2E_DATABASE_URL). Copy .env.example to .env at the repo root.");
  const url = new URL(base);
  url.pathname = `${url.pathname}_e2e`;
  return url.toString();
}

const HOME_RAIL_JOURNEYS = ["home-auctions.spec.ts", "featured-auctions.spec.ts"];

export default defineConfig({
  testDir: "./e2e",
  // Starts every run from an empty database (after the servers below are up).
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: webOrigin,
    trace: "retain-on-failure",
  },
  projects: [
    // Journeys that check the home page's rails ("Ending soon", "Newly listed", Featured) show only the
    // first few Auctions, so other journeys' Auctions could push theirs out: they run first, on the
    // empty database, before everything else starts.
    { name: "home-rails", testMatch: HOME_RAIL_JOURNEYS, use: { ...devices["Desktop Chrome"] } },
    { name: "chromium", testIgnore: HOME_RAIL_JOURNEYS, dependencies: ["home-rails"], use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: [
    {
      name: "api",
      command: "pnpm --filter @cardealer/api db:prepare && pnpm --filter @cardealer/api start",
      url: `http://localhost:${apiPort}/api/v1/health/ready`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        NODE_ENV: "test",
        API_PORT: String(apiPort),
        DATABASE_URL: e2eDatabaseUrl(),
        CORS_ORIGINS: webOrigin,
        WEB_APP_URL: webOrigin,
        // Every journey comes from 127.0.0.1.
        DISABLE_RATE_LIMITS: "true",
        // Shows the Google button. A test-mode API accepts fake Google tokens; journeys stub Google's
        // script with e2e/support/google.ts (other journeys load the real one, which never signs in).
        GOOGLE_CLIENT_ID: "e2e-client.apps.googleusercontent.com",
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
