import { afterAll, beforeEach } from "vitest";
import { databaseName, ensureDatabaseFromTemplate } from "../../scripts/db-admin.ts";
import { closeTestDatabase, resetTestDatabase } from "./test-app.ts";
import { templateDatabaseUrl, workerDatabaseUrl } from "./test-database.ts";

// Runs before each test file, inside its worker.
const templateUrl = templateDatabaseUrl();
const workerUrl = workerDatabaseUrl(templateUrl, process.env.VITEST_POOL_ID ?? "1");
await ensureDatabaseFromTemplate(workerUrl, databaseName(templateUrl));
process.env.DATABASE_URL = workerUrl;

beforeEach(resetTestDatabase);
afterAll(closeTestDatabase);
