import { existsSync } from "node:fs";
import { defineConfig } from "vitest/config";

// Variables already in the environment (e.g. in CI) win over the repo-root .env.
const rootEnv = new URL("../../.env", import.meta.url);
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    globalSetup: ["test/support/global-setup.ts"],
    setupFiles: ["test/support/worker-setup.ts"],
    testTimeout: 15_000,
    hookTimeout: 30_000,
  },
});
