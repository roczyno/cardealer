import { expect, test, type APIRequestContext } from "@playwright/test";

/** The verification link in the last email sent to `address` (read from the test-only outbox endpoint). */
async function lastVerificationLink(request: APIRequestContext, address: string): Promise<string> {
  const response = await request.get("/api/v1/__test__/emails/last", { params: { to: address } });
  expect(response.ok()).toBe(true);
  const { text } = (await response.json()) as { text: string };
  const link = text.match(/https?:\/\/\S+\/verify-email\?token=[\w-]+/)?.[0];
  if (!link) throw new Error(`No verification link in: ${text}`);
  return link;
}

const uniqueEmail = (name: string) => `${name}.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.com`;

test("a visitor signs up, resends the email and verifies through the newest link", async ({ page, request }) => {
  const email = uniqueEmail("ama");
  await page.goto("/");
  await page.getByRole("banner").getByRole("link", { name: "Sign up" }).click();

  await page.getByLabel("First name").fill("Ama");
  await page.getByLabel("Last name").fill("Mensah");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("correct horse battery");
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();
  const firstLink = await lastVerificationLink(request, email);

  await page.getByRole("button", { name: "Resend email" }).click();
  await expect(page.getByRole("status")).toContainText("sent it a new link");
  await expect.poll(() => lastVerificationLink(request, email)).not.toBe(firstLink);

  await page.goto(firstLink);
  await expect(page.getByRole("heading", { name: "This link has been replaced" })).toBeVisible();

  await page.goto(await lastVerificationLink(request, email));
  await expect(page.getByRole("heading", { name: "Email verified" })).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "Log in" })).toBeVisible();
});

test("the sign-up form explains problems inline before submitting", async ({ page }) => {
  await page.goto("/signup");

  await page.getByLabel("Email").fill("not-an-email");
  await page.getByLabel("Password", { exact: true }).fill("too short");
  await page.getByLabel("Password", { exact: true }).blur();
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page.getByText("Enter your first name")).toBeVisible();
  await expect(page.getByText("Enter a valid email address")).toBeVisible();
  await expect(page.getByText("Use at least 10 characters")).toBeVisible();
  await expect(page).toHaveURL(/\/signup$/);

  await page.getByLabel("Password", { exact: true }).fill("long enough now");
  await expect(page.getByText("Use at least 10 characters")).toBeHidden();
});

test("a broken verification link offers a new one", async ({ page }) => {
  await page.goto("/verify-email?token=not-a-real-token");

  await expect(page.getByRole("heading", { name: "This link isn't valid" })).toBeVisible();
  await page.getByLabel("Email").fill(uniqueEmail("kofi"));
  await page.getByRole("button", { name: "Send a new link" }).click();

  await expect(page.getByRole("status")).toContainText("we've sent it a new link");
});
