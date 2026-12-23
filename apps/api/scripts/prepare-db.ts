// Creates DATABASE_URL's database if missing and applies migrations. Run before `dev` and e2e.
import { ensureDatabase, migrateDeploy, redactUrl } from "./db-admin.ts";

const url = process.env.DATABASE_URL;
if (!url) {
  process.stderr.write("DATABASE_URL is not set. Copy .env.example to .env at the repo root.\n");
  process.exit(1);
}

await ensureDatabase(url);
migrateDeploy(url);
process.stdout.write(`Database ready: ${redactUrl(url)}\n`);
