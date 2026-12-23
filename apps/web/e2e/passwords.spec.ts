import { expect, test, type Page } from "@playwright/test";
import { createVerifiedUser, lastResetLink, PASSWORD } from "./support/accounts";

const NEW_PASSWORD = "a brand new passphrase";

async function logIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
}

const signedInAsAma = (page: Page) => expect(page.getByRole("banner").getByRole("link", { name: "Ama" })).toBeVisible();

test("a user who forgot their password resets it with the emailed link and is signed in", async ({ page, request }) => {
  const { email } = await createVerifiedUser(request);

  await page.goto("/login");
  await page.getByRole("link", { name: "Forgot your password?" }).click();
  await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();

  const link = await lastResetLink(request, email);
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Choose a new password" })).toBeVisible();
  await page.getByLabel("New password").fill("too short");
  await page.getByRole("button", { name: "Set new password" }).click();
  await expect(page.getByText("Use at least 10 characters")).toBeVisible();
  await page.getByLabel("New password").fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Set new password" }).click();

  await expect(page.getByRole("heading", { name: "Password changed" })).toBeVisible();
  await signedInAsAma(page);
  await page.reload();
  await signedInAsAma(page);

  // The link works once.
  await page.getByRole("banner").getByRole("button", { name: "Log out" }).click();
  await page.goto(link);
  await page.getByLabel("New password").fill("yet another passphrase");
  await page.getByRole("button", { name: "Set new password" }).click();
  await expect(page.getByRole("heading", { name: "This link has already been used" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send a new link" })).toBeVisible();

  await logIn(page, email, NEW_PASSWORD);
  await signedInAsAma(page);
});

test("a reset link without a token asks for a new one", async ({ page }) => {
  await page.goto("/reset-password");

  await expect(page.getByRole("heading", { name: "This link isn't valid" })).toBeVisible();
  await page.getByLabel("Email").fill("nobody@example.com");
  await page.getByRole("button", { name: "Send a new link" }).click();
  await expect(page.getByRole("status")).toContainText("If that address has an account");
});

test("a signed-in user changes their password on the account page", async ({ page, request }) => {
  const { email } = await createVerifiedUser(request);
  await logIn(page, email, PASSWORD);
  await signedInAsAma(page);
  await page.goto("/account");

  const section = page.getByRole("region", { name: "Password" });
  await section.getByLabel("Current password").fill("not my password");
  await section.getByLabel("New password").fill(NEW_PASSWORD);
  await section.getByRole("button", { name: "Change password" }).click();
  await expect(section.getByText("Your current password is incorrect.")).toBeVisible();

  await section.getByLabel("Current password").fill(PASSWORD);
  await section.getByRole("button", { name: "Change password" }).click();
  await expect(section.getByRole("status")).toContainText("Your password has been changed");
  await expect(section.getByLabel("Current password")).toHaveValue("");

  // Still signed in here.
  await page.reload();
  await signedInAsAma(page);

  await page.getByRole("banner").getByRole("button", { name: "Log out" }).click();
  await logIn(page, email, PASSWORD);
  await expect(page.getByRole("alert")).toContainText("Incorrect email or password");
  await logIn(page, email, NEW_PASSWORD);
  await signedInAsAma(page);
});
