import { describe, expect, it } from "vitest";
import { verifyPassword } from "../src/modules/auth/password.ts";
import { runCli } from "./support/cli.ts";
import { createTestApp } from "./support/test-app.ts";

const SAMPLE_PASSWORD = "sample-password";

const allUsers = () =>
  createTestApp().deps.db.user.findMany({
    orderBy: { email: "asc" },
    select: { email: true, role: true, emailVerifiedAt: true, passwordHash: true },
  });

describe("sample-user seed", () => {
  it("creates verified, unverified, Google-only and Admin sample users", async () => {
    const run = await runCli("seed");

    expect(run.stderr).toBe("");
    expect(run.code).toBe(0);
    const users = await allUsers();
    expect(users.map(({ email, role, emailVerifiedAt, passwordHash }) => ({
      email,
      role,
      verified: emailVerifiedAt !== null,
      hasPassword: passwordHash !== null,
    }))).toEqual([
      { email: "admin@example.com", role: "ADMIN", verified: true, hasPassword: true },
      { email: "google-only@example.com", role: "USER", verified: true, hasPassword: false },
      { email: "unverified@example.com", role: "USER", verified: false, hasPassword: true },
      { email: "verified@example.com", role: "USER", verified: true, hasPassword: true },
    ]);
    for (const { passwordHash } of users.filter((user) => user.passwordHash)) {
      expect(await verifyPassword(SAMPLE_PASSWORD, passwordHash ?? "")).toBe(true);
    }
    expect(run.stdout).toContain(SAMPLE_PASSWORD);
    expect(run.stdout).toContain("verified@example.com");
  });

  it("can be re-run: restores the sample users and leaves everyone else alone", async () => {
    const { http, deps } = createTestApp();
    await runCli("seed");
    await http
      .post("/api/v1/auth/register")
      .send({ firstName: "Real", lastName: "Person", email: "real@example.com", password: "real-password-1" })
      .expect(202);
    await deps.db.user.update({ where: { email: "admin@example.com" }, data: { role: "USER" } });

    const again = await runCli("seed");

    expect(again.code).toBe(0);
    const users = await allUsers();
    expect(users.map(({ email }) => email)).toEqual([
      "admin@example.com",
      "google-only@example.com",
      "real@example.com",
      "unverified@example.com",
      "verified@example.com",
    ]);
    expect(users.find(({ email }) => email === "admin@example.com")?.role).toBe("ADMIN");
    expect(users.find(({ email }) => email === "real@example.com")).toMatchObject({ role: "USER", emailVerifiedAt: null });
  });

  it("refuses to run against production unless forced", async () => {
    const refused = await runCli("seed", [], { env: { NODE_ENV: "production" } });

    expect(refused.code).toBe(1);
    expect(refused.stderr).toContain("production");
    expect(refused.stderr).toContain("--force");
    expect(await allUsers()).toEqual([]);

    const forced = await runCli("seed", ["--force"], { env: { NODE_ENV: "production" } });

    expect(forced.code).toBe(0);
    expect(await allUsers()).toHaveLength(4);
  });
});
