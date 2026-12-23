import {
  databaseName,
  dropDatabasesWithPrefix,
  ensureDatabase,
  migrateDeploy,
} from "../../scripts/db-admin.ts";
import { templateDatabaseUrl, workerDatabasePrefix } from "./test-database.ts";

/** Runs once per `vitest` run: migrates the template and discards last run's worker copies. */
export default async function globalSetup() {
  const templateUrl = templateDatabaseUrl();
  const devUrl = process.env.DATABASE_URL;
  if (devUrl && databaseName(devUrl) === databaseName(templateUrl)) {
    throw new Error("TEST_DATABASE_URL must name a different database from DATABASE_URL.");
  }
  await dropDatabasesWithPrefix(templateUrl, workerDatabasePrefix(templateUrl));
  await ensureDatabase(templateUrl);
  migrateDeploy(templateUrl);
}
