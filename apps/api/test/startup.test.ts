import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const apiDir = fileURLToPath(new URL("..", import.meta.url));

/** Starts the real entry point (`pnpm start` runs the same file) with exactly `env`. */
function startApi(env: Record<string, string>) {
  const child = spawn(process.execPath, ["src/main.ts"], {
    cwd: apiDir,
    env: { PATH: process.env.PATH ?? "", ...env },
  });
  let output = "";
  child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
  child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
  const exited = new Promise<number | null>((resolve) => child.on("exit", (code) => resolve(code)));
  return { child, exited, output: () => output };
}

async function waitFor<T>(probe: () => T | undefined, timeoutMs = 10_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = probe();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error("timed out");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

describe("startup", () => {
  let running: ChildProcess | undefined;
  afterEach(() => {
    running?.kill("SIGTERM");
    running = undefined;
  });

  it("refuses to start on missing or invalid configuration, naming each bad variable", async () => {
    const api = startApi({
      NODE_ENV: "production",
      API_PORT: "not-a-port",
      DATABASE_URL: "mysql://admin:hunter2-secret@db.example/cardealer",
      CORS_ORIGINS: "not a url",
    });

    expect(await api.exited).toBe(1);
    const output = api.output();
    expect(output).toContain("API_PORT");
    expect(output).toContain("DATABASE_URL");
    expect(output).toContain("CORS_ORIGINS");
    expect(output).not.toContain("hunter2-secret");
  });

  it("refuses to start with only some of the R2 storage settings", async () => {
    const api = startApi({
      API_PORT: "0",
      DATABASE_URL: "postgresql://cardealer:cardealer@localhost:5432/cardealer",
      R2_BUCKET: "cardealer-photos",
    });

    expect(await api.exited).toBe(1);
    expect(api.output()).toMatch(/R2_ACCESS_KEY_ID.*set every R2 setting, or none/);
  });

  it("refuses to start when a required variable is missing", async () => {
    const api = startApi({ API_PORT: "0" });

    expect(await api.exited).toBe(1);
    expect(api.output()).toMatch(/DATABASE_URL.*is required/);
  });

  it("refuses to start in production without email, web app, token-signing, payment and photo storage settings", async () => {
    const api = startApi({
      NODE_ENV: "production",
      API_PORT: "0",
      DATABASE_URL: "postgresql://cardealer:cardealer@localhost:5432/cardealer",
      CORS_ORIGINS: "https://cardealer.example",
      DISABLE_RATE_LIMITS: "true",
    });

    expect(await api.exited).toBe(1);
    const output = api.output();
    expect(output).toMatch(/DISABLE_RATE_LIMITS.*cannot be used in production/);
    for (const variable of [
      "WEB_APP_URL",
      "RESEND_API_KEY",
      "EMAIL_FROM",
      "JWT_SECRET",
      "PAYSTACK_SECRET_KEY",
      "R2_ACCOUNT_ID",
      "R2_ACCESS_KEY_ID",
      "R2_SECRET_ACCESS_KEY",
      "R2_BUCKET",
      "R2_PUBLIC_URL",
    ]) {
      expect(output).toMatch(new RegExp(`${variable}.*is required in production`));
    }
  });

  it("treats an empty variable as unset: optional ones fall back, required ones are reported missing", async () => {
    const missing = startApi({ API_PORT: "0", DATABASE_URL: "" });
    expect(await missing.exited).toBe(1);
    expect(missing.output()).toMatch(/DATABASE_URL.*is required/);

    const api = startApi({
      NODE_ENV: "development",
      API_PORT: "0",
      DATABASE_URL: process.env.DATABASE_URL ?? "",
      LOG_LEVEL: "",
      ANTHROPIC_API_KEY: "",
      RESEND_API_KEY: "",
      WEB_APP_URL: "",
      JWT_SECRET: "",
      PASSWORD_HASH_ROUNDS: "",
      R2_BUCKET: "",
    });
    running = api.child;

    const port = await waitFor(() => api.output().match(/"port":(\d+)/)?.[1]);
    const ready = await fetch(`http://127.0.0.1:${port}/api/v1/health/ready`);
    expect(ready.status).toBe(200);
    // No Anthropic key, so AI is unavailable (rather than a startup failure).
    const ai = await fetch(`http://127.0.0.1:${port}/api/v1/ai/features`);
    const { features } = (await ai.json()) as { features: Array<{ available: boolean }> };
    expect(features.length).toBeGreaterThan(0);
    expect(features.every((feature) => !feature.available)).toBe(true);
  });

  it("starts and serves requests with valid configuration", async () => {
    const api = startApi({
      NODE_ENV: "test",
      API_PORT: "0",
      DATABASE_URL: process.env.DATABASE_URL ?? "",
      LOG_LEVEL: "info",
    });
    running = api.child;

    const port = await waitFor(() => api.output().match(/"port":(\d+)/)?.[1]);
    const response = await fetch(`http://127.0.0.1:${port}/api/v1/health/ready`);

    expect(response.status).toBe(200);
    expect(response.headers.get("x-request-id")).toBeTruthy();
  });
});
