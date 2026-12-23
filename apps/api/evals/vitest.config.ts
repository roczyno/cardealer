import { defineConfig } from "vitest/config";

// The eval harness's own tests: graders over recorded outputs and offline dry runs. No database, no API key.
export default defineConfig({
  test: {
    root: import.meta.dirname,
    include: ["test/**/*.test.ts"],
    testTimeout: 30_000,
  },
});
