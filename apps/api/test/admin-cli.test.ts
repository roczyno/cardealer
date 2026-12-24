import { describe, expect, it } from "vitest";
import { runCli } from "./support/cli.ts";
import { createTestApp } from "./support/test-app.ts";

const PASSWORD = "admin-password-123";

function findUser(email: string) {
  return createTestApp().deps.db.user.findUnique({ where: { email } });
}

describe("admin command", () => {
  it("creates a verified Admin with the password read from stdin", async () => {
    const run = await runCli(
      "create-admin",
      ["--email", "  Root@Example.com ", "--first-name", "Esi", "--last-name", "Admin"],
      { input: `${PASSWORD}\n` },
    );

    expect(run.stderr).toBe("");
    expect(run.code).toBe(0);
    expect(run.stdout).toContain("Created Admin root@example.com");
    const user = await findUser("root@example.com");
    expect(user).toMatchObject({ role: "ADMIN", firstName: "Esi", lastName: "Admin" });
    expect(user?.emailVerifiedAt).toBeInstanceOf(Date);
    const login = await createTestApp().http.post("/api/v1/auth/login").send({ email: "root@example.com", password: PASSWORD });
    expect(login.status).toBe(200);
    expect(login.body.user).toMatchObject({ role: "ADMIN", verified: true });
  });

  it("promotes an existing user to Admin without touching their password or verification", async () => {
    const { http } = createTestApp();
    await http
      .post("/api/v1/auth/register")
      .send({ firstName: "Kofi", lastName: "Boateng", email: "kofi@example.com", password: "kofi-password-1" })
      .expect(202);
    const before = await findUser("kofi@example.com");

    const run = await runCli("create-admin", ["--email", "KOFI@example.com"]);

    expect(run.code).toBe(0);
    expect(run.stdout).toContain("Promoted kofi@example.com to Admin");
    expect(run.stdout).toContain("has not verified their email address yet");
    const after = await findUser("kofi@example.com");
    expect(after).toMatchObject({ role: "ADMIN", passwordHash: before?.passwordHash, emailVerifiedAt: null });
  });

  it("can be re-run: an existing Admin is left as is", async () => {
    const create = ["--email", "root@example.com", "--first-name", "Esi", "--last-name", "Admin"];
    await runCli("create-admin", create, { input: `${PASSWORD}\n` });
    const first = await findUser("root@example.com");

    const again = await runCli("create-admin", create, { input: "a-different-password\n" });

    expect(again.code).toBe(0);
    expect(again.stdout).toContain("root@example.com is already an Admin; nothing changed");
    expect(await findUser("root@example.com")).toEqual(first);
    expect(await createTestApp().deps.db.user.count()).toBe(1);
  });

  it("refuses to create a user without names or with a password that breaks the policy", async () => {
    const noNames = await runCli("create-admin", ["--email", "new@example.com"], { input: `${PASSWORD}\n` });
    expect(noNames.code).toBe(1);
    expect(noNames.stderr).toContain("No user has the email new@example.com");

    const shortPassword = await runCli(
      "create-admin",
      ["--email", "new@example.com", "--first-name", "New", "--last-name", "Admin"],
      { input: "short\n" },
    );
    expect(shortPassword.code).toBe(1);
    expect(shortPassword.stderr).toContain("Invalid password");

    expect(await findUser("new@example.com")).toBeNull();
  });

  it("reports missing or unknown options with its usage", async () => {
    const missing = await runCli("create-admin", []);
    expect(missing.code).toBe(1);
    expect(missing.stderr).toContain("--email is required");
    expect(missing.stderr).toContain("Usage:");

    const unknown = await runCli("create-admin", ["--email", "a@example.com", "--role", "ADMIN"]);
    expect(unknown.code).toBe(1);
    expect(unknown.stderr).toContain("Usage:");
  });
});
