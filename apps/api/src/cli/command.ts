// Shared plumbing for operator commands (`src/cli/*.ts`): config, database, argument parsing,
// output and exit codes. Commands talk to the database directly; they never go through the API.
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { parseArgs, type ParseArgsOptionsConfig } from "node:util";
import { SystemClock } from "../adapters/clock/system-clock.ts";
import { InvalidConfigError, loadCliConfig, type CliConfig } from "../config.ts";
import { createDatabaseClient, type Database } from "../db/client.ts";
import type { Clock } from "../ports/clock.ts";

/** An expected failure: its message is shown to the operator as is, and the command exits with 1. */
export class CommandError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CommandError";
  }
}

export interface CommandContext {
  config: CliConfig;
  db: Database;
  clock: Clock;
  /** Writes one line to stdout. */
  print(line?: string): void;
}

/** Runs a command, turning failures into a message on stderr and exit code 1. */
export async function runCommand(command: (context: CommandContext) => Promise<void>): Promise<void> {
  let db: Database | undefined;
  try {
    const config = loadCliConfig(process.env);
    db = createDatabaseClient(config.DATABASE_URL);
    await command({ config, db, clock: new SystemClock(), print: (line = "") => process.stdout.write(`${line}\n`) });
  } catch (error) {
    process.exitCode = 1;
    if (error instanceof CommandError || error instanceof InvalidConfigError) process.stderr.write(`${error.message}\n`);
    else process.stderr.write(`${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
  } finally {
    await db?.$disconnect();
  }
}

/** Parses `--name value` options, reporting unknown or malformed ones with the command's usage. */
export function parseOptions<T extends ParseArgsOptionsConfig>(options: T, usage: string) {
  // `pnpm <script> -- --flag` passes the `--` through; accept it.
  const args = process.argv.slice(2);
  if (args[0] === "--") args.shift();
  try {
    return parseArgs({ args, options, strict: true, allowPositionals: false }).values;
  } catch (error) {
    throw new CommandError(`${error instanceof Error ? error.message : String(error)}\n\n${usage}`);
  }
}

/**
 * Reads a secret without echoing it: prompts twice on a terminal, otherwise reads the first line
 * of stdin (so it can be piped in, and never appears in shell history or the process list).
 */
export async function readSecret(prompt: string): Promise<string> {
  if (!process.stdin.isTTY) {
    let input = "";
    for await (const chunk of process.stdin) input += String(chunk);
    return input.split(/\r?\n/)[0] ?? "";
  }
  const first = await promptHidden(`${prompt}: `);
  const second = await promptHidden(`${prompt} (again): `);
  if (first !== second) throw new CommandError("The two entries did not match.");
  return first;
}

async function promptHidden(prompt: string): Promise<string> {
  process.stderr.write(prompt);
  const muted = new Writable({ write: (_chunk, _encoding, done) => done() });
  const reader = createInterface({ input: process.stdin, output: muted, terminal: true });
  try {
    return await reader.question("");
  } finally {
    reader.close();
    process.stderr.write("\n");
  }
}
