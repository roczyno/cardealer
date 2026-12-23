import { expect, test } from "@playwright/test";
import { createVerifiedUser, PASSWORD, uniqueEmail } from "./support/accounts";
import { stubGoogle } from "./support/google";

test("a new user continues with Google, then adds a password", async ({ page }) => {
  const email = uniqueEmail("efua");
  await stubGoogle(page, { sub: `google-${email}`, email, email_verified: true, given_name: "Efua", family_name: "Owusu" });

  await page.goto("/account");
  await expect(page).toHaveURL(/\/login\?returnTo=/);
  await page.getByRole("button", { name: "Continue with Google" }).click();

  await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
  await expect(page.getByRole("banner").getByRole("link", { name: "Efua" })).toBeVisible();
  const methods = page.getByRole("region", { name: "Sign-in methods" });
  await expect(methods.getByRole("listitem").filter({ hasText: "Google" })).toContainText("In use");
  await expect(methods.getByRole("listitem").filter({ hasText: "Email and password" })).toContainText("Not set up");

  const password = page.getByRole("region", { name: "Password" });
  await password.getByLabel("New password").fill("short");
  await password.getByRole("button", { name: "Set password" }).click();
  await expect(password.getByText("Use at least 10 characters")).toBeVisible();
  await password.getByLabel("New password").fill(PASSWORD);
  await password.getByRole("button", { name: "Set password" }).click();
  await expect(methods.getByRole("listitem").filter({ hasText: "Email and password" })).toContainText("In use");
  await expect(password.getByLabel("Current password")).toBeVisible();

  await page.getByRole("banner").getByRole("button", { name: "Log out" }).click();
  await expect(page.getByRole("banner").getByRole("link", { name: "Efua" })).toHaveCount(0);
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("banner").getByRole("link", { name: "Efua" })).toBeVisible();
});

test("Google sign-in is refused for an existing account when Google hasn't verified the email", async ({ page, request }) => {
  const { email } = await createVerifiedUser(request);
  await stubGoogle(page, { sub: `impostor-${email}`, email, email_verified: false });

  await page.goto("/login");
  await page.getByRole("button", { name: "Continue with Google" }).click();

  await expect(page.getByRole("alert")).toContainText("There's already an account with this email");
  await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
});
