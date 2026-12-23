import { expect, test, type Page } from "@playwright/test";
import { createVerifiedUser, lastVerificationLink, PASSWORD, uniqueEmail } from "./support/accounts";

async function logIn(page: Page, email: string, password = PASSWORD) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
}

test("golden path: sign up, verify, log in, reload with the session kept, log out", async ({ page, request }) => {
  const email = uniqueEmail("ama");
  await page.goto("/signup");
  await page.getByLabel("First name").fill("Ama");
  await page.getByLabel("Last name").fill("Mensah");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();

  await page.goto(await lastVerificationLink(request, email));
  await expect(page.getByRole("heading", { name: "Email verified" })).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: "Log in" }).click();

  await logIn(page, email);
  const header = page.getByRole("banner");
  await expect(header.getByRole("link", { name: "Ama" })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  // The access token lives in memory only.
  expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);

  await page.reload();
  await expect(header.getByRole("link", { name: "Ama" })).toBeVisible();
  await header.getByRole("link", { name: "Ama" }).click();
  await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
  await expect(page.getByText("Verified", { exact: true })).toBeVisible();

  await header.getByRole("button", { name: "Log out" }).click();
  await expect(header.getByRole("link", { name: "Log in" })).toBeVisible();
  await page.reload();
  await expect(header.getByRole("link", { name: "Log in" })).toBeVisible();
  await page.goto("/account");
  await expect(page).toHaveURL(/\/login\?returnTo=%2Faccount$/);
});

test("a visitor opening a members-only page logs in and comes back to it", async ({ page, request }) => {
  const { email } = await createVerifiedUser(request);

  await page.goto("/account");
  await expect(page).toHaveURL(/\/login\?returnTo=%2Faccount$/);
  await expect(page.getByText("Log in to continue.")).toBeVisible();

  await logIn(page, email, "not the password");
  await expect(page.getByRole("alert")).toHaveText("Incorrect email or password.");

  await logIn(page, email);
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();

  // Signed-in users are sent away from the log-in and sign-up pages.
  await page.goto("/login");
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/signup");
  await expect(page).toHaveURL(/\/$/);
});

test("log out everywhere ends the session in every browser", async ({ browser, request }) => {
  const { email } = await createVerifiedUser(request, "kofi");
  const laptop = await (await browser.newContext()).newPage();
  const phone = await (await browser.newContext()).newPage();
  for (const page of [laptop, phone]) {
    await page.goto("/login");
    await logIn(page, email);
    await expect(page.getByRole("banner").getByRole("link", { name: "Ama" })).toBeVisible();
  }

  await laptop.goto("/account");
  await laptop.getByRole("button", { name: "Log out everywhere" }).click();
  await expect(laptop.getByRole("banner").getByRole("link", { name: "Log in" })).toBeVisible();

  await phone.reload();
  await expect(phone.getByRole("banner").getByRole("link", { name: "Log in" })).toBeVisible();
});

test("requests that fail with an expired access token share one refresh and are retried", async ({ page, request }) => {
  const { email } = await createVerifiedUser(request);
  await page.goto("/login?returnTo=%2Faccount");
  await logIn(page, email);
  await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();

  // Pretend the current access token has expired: the API refuses it until the client renews it.
  let staleToken: string | undefined;
  await page.route("**/api/v1/health/ready", async (route) => {
    const token = route.request().headers()["authorization"];
    staleToken ??= token;
    if (token === staleToken) {
      await route.fulfill({ status: 401, json: { code: "UNAUTHENTICATED", message: "Log in to continue." } });
    } else {
      await route.continue();
    }
  });
  let refreshes = 0;
  page.on("request", (sent) => {
    if (new URL(sent.url()).pathname === "/api/v1/auth/refresh") refreshes++;
  });

  // Three requests at once through the app's own API client (served as a module by the dev server).
  const statuses = await page.evaluate(async (clientModule) => {
    const { api } = (await import(/* @vite-ignore */ clientModule)) as {
      api: { GET: (path: string) => Promise<{ response: Response }> };
    };
    const results = await Promise.all([1, 2, 3].map(() => api.GET("/api/v1/health/ready")));
    return results.map(({ response }) => response.status);
  }, "/src/api/client.ts");

  expect(statuses).toEqual([200, 200, 200]);
  expect(refreshes).toBe(1);
  expect(staleToken).toMatch(/^Bearer /);
});
