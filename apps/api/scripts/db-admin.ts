// Database administration shared by `db:prepare` (dev/e2e) and the test harness.
// Only ever touches the databases named in the URLs it is given.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";

const DUPLICATE_DATABASE = "42P04";
const apiDir = fileURLToPath(new URL("..", import.meta.url));

export function databaseName(url: string): string {
  const name = new URL(url).pathname.slice(1);
  if (!name) throw new Error(`Database URL has no database name: ${redactUrl(url)}`);
  return name;
}

export function withDatabaseName(url: string, name: string): string {
  const next = new URL(url);
  next.pathname = `/${name}`;
  return next.toString();
}

export function redactUrl(url: string): string {
  const safe = new URL(url);
  if (safe.password) safe.password = "***";
  return safe.toString();
}

/** Runs `fn` with a connection to the server's maintenance database. */
async function withServer<T>(url: string, fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: withDatabaseName(url, "postgres") });
  try {
    await client.connect();
  } catch (error) {
    throw new Error(
      `Cannot reach Postgres at ${redactUrl(url)}. Is it running? Start it with \`pnpm db:up\`.`,
      { cause: error },
    );
  }
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

async function createDatabase(client: pg.Client, name: string, template?: string) {
  const exists = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
  if (exists.rowCount) return;
  const from = template ? ` TEMPLATE ${client.escapeIdentifier(template)}` : "";
  try {
    await client.query(`CREATE DATABASE ${client.escapeIdentifier(name)}${from}`);
  } catch (error) {
    if ((error as { code?: string }).code !== DUPLICATE_DATABASE) throw error;
  }
}

/** Creates the database in `url` if it does not exist yet. */
export function ensureDatabase(url: string): Promise<void> {
  return withServer(url, (client) => createDatabase(client, databaseName(url)));
}

/** Creates the database in `url` as a copy of `templateName` if it does not exist yet. */
export function ensureDatabaseFromTemplate(url: string, templateName: string): Promise<void> {
  return withServer(url, (client) => createDatabase(client, databaseName(url), templateName));
}

/** Drops every database whose name starts with `prefix`. */
export function dropDatabasesWithPrefix(url: string, prefix: string): Promise<void> {
  return withServer(url, async (client) => {
    const { rows } = await client.query<{ datname: string }>(
      "SELECT datname FROM pg_database WHERE starts_with(datname, $1)",
      [prefix],
    );
    for (const { datname } of rows) {
      await client.query(`DROP DATABASE IF EXISTS ${client.escapeIdentifier(datname)} WITH (FORCE)`);
    }
  });
}

/** Applies pending Prisma migrations to the database in `url`. */
export function migrateDeploy(url: string): void {
  execFileSync("pnpm", ["exec", "prisma", "migrate", "deploy"], {
    cwd: apiDir,
    env: { ...process.env, DATABASE_URL: url },
    stdio: "pipe",
  });
}
