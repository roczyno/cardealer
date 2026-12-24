import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

// Load the repo-root .env for CLI use; variables already set in the environment win.
const rootEnv = new URL("../../.env", import.meta.url);
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // Not env("DATABASE_URL"): `prisma generate` (run on install) must work without a database.
  datasource: { url: process.env.DATABASE_URL ?? "" },
});
