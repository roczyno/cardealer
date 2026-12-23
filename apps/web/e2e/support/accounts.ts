import { expect, type APIRequestContext, type Page } from "@playwright/test";

export const PASSWORD = "correct horse battery";

export const uniqueEmail = (name: string) => `${name}.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.com`;

/** The link to `path` (e.g. "/verify-email") in the last email sent to `address`, from the test-only outbox endpoint. */
async function lastEmailLink(request: APIRequestContext, address: string, path: string): Promise<string> {
  const response = await request.get("/api/v1/__test__/emails/last", { params: { to: address } });
  expect(response.ok()).toBe(true);
  const { text } = (await response.json()) as { text: string };
  const link = text.match(new RegExp(`https?://\\S+${path}\\?token=[\\w-]+`))?.[0];
  if (!link) throw new Error(`No ${path} link in: ${text}`);
  return link;
}

/** The verification link in the last email sent to `address`. */
export const lastVerificationLink = (request: APIRequestContext, address: string) =>
  lastEmailLink(request, address, "/verify-email");

/** The password reset link in the last email sent to `address`. */
export const lastResetLink = (request: APIRequestContext, address: string) => lastEmailLink(request, address, "/reset-password");

/** Signs up and verifies a new user through the API (for journeys that start signed out with an account). */
export async function createVerifiedUser(request: APIRequestContext, name = "ama") {
  const email = uniqueEmail(name);
  const registered = await request.post("/api/v1/auth/register", {
    data: { firstName: "Ama", lastName: "Mensah", email, password: PASSWORD },
  });
  expect(registered.status()).toBe(202);
  const token = new URL(await lastVerificationLink(request, email)).searchParams.get("token");
  expect((await request.post("/api/v1/auth/verify-email", { data: { token } })).ok()).toBe(true);
  return { email, password: PASSWORD };
}

/** Logs in through the log-in page and waits to land on the home page (or `returnTo`). */
export async function logIn(page: Page, user: { email: string; password: string }) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("link", { name: "Ama" })).toBeVisible();
}
