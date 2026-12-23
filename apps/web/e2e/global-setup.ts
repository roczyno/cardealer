import type { FullConfig } from "@playwright/test";

/**
 * Runs once per `pnpm e2e`, after the servers are up: empties the e2e database (test-only API route),
 * so Auctions and users left by earlier runs never push a journey's data out of a list or a rail.
 */
export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0]?.use.baseURL;
  if (!baseURL) throw new Error("Playwright needs a baseURL");
  const response = await fetch(new URL("/api/v1/__test__/database/reset", baseURL), { method: "POST" });
  if (response.status !== 204) throw new Error(`Could not reset the e2e database: ${response.status} ${await response.text()}`);
}
