import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const apiDir = fileURLToPath(new URL("../..", import.meta.url));

export interface CliRun {
  code: number | null;
  stdout: string;
  stderr: string;
}

export interface CliOptions {
  /** Extra or overriding environment variables. */
  env?: Record<string, string>;
  /** Written to the command's stdin, which is then closed. */
  input?: string;
}

/**
 * Runs an operator command (`src/cli/<name>.ts`) as its own process, the way an operator would,
 * against this test worker's database.
 */
export function runCli(name: string, args: string[] = [], options: CliOptions = {}): Promise<CliRun> {
  const child = spawn(process.execPath, [`src/cli/${name}.ts`, ...args], {
    cwd: apiDir,
    env: {
      PATH: process.env.PATH ?? "",
      NODE_ENV: "development",
      DATABASE_URL: process.env.DATABASE_URL ?? "",
      // Lowest bcrypt cost: hashing stays real but fast.
      PASSWORD_HASH_ROUNDS: "4",
      ...options.env,
    },
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
  child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
  child.stdin.end(options.input ?? "");
  return new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}
