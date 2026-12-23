import { expect, test, type APIRequestContext, type Browser } from "@playwright/test";
import { createVerifiedUser } from "./support/accounts";
import { listAuction } from "./support/auctions";

const HOUR = 60 * 60 * 1000;

async function accessTokenFor(request: APIRequestContext, user: { email: string; password: string }) {
  const login = await request.post("/api/v1/auth/login", { data: user });
  expect(login.ok()).toBe(true);
  return ((await login.json()) as { accessToken: string }).accessToken;
}

async function setPhone(request: APIRequestContext, accessToken: string, phone: string) {
  const response = await request.patch("/api/v1/me", { headers: { Authorization: `Bearer ${accessToken}` }, data: { phone } });
  expect(response.ok(), await response.text()).toBe(true);
}

/** A fresh browser session logged in as `user`, on the Sales page. */
async function salesPageAs(browser: Browser, user: { email: string; password: string }) {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/login");
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.getByRole("banner").getByRole("link", { name: "Sales" }).click();
  await expect(page.getByRole("heading", { name: "Your Sales" })).toBeVisible();
  return page;
}

test("after Buy Now, the Winner and Seller see their Sale and each other's phone, and both confirm it", async ({ browser, request }) => {
  const title = `Sale Corolla ${Date.now()}`;
  const auction = await listAuction(request, title, 24 * HOUR, { buyNowPrice: 9_000_000 });
  await setPhone(request, auction.seller.accessToken, "024 123 4567");
  const winner = await createVerifiedUser(request, "kofi");
  const winnerToken = await accessTokenFor(request, winner);
  await setPhone(request, winnerToken, "020 765 4321");
  const bought = await request.post(`/api/v1/auctions/${auction.id}/buy-now`, { headers: { Authorization: `Bearer ${winnerToken}` } });
  expect(bought.ok(), await bought.text()).toBe(true);
  // The Sale is opened by a background job just after the close (pg-boss polls, slower while the
  // other journeys keep the API busy).
  await expect
    .poll(
      async () => {
        const sales = await request.get("/api/v1/sales", { headers: { Authorization: `Bearer ${winnerToken}` } });
        return ((await sales.json()) as { items: unknown[] }).items.length;
      },
      { timeout: 20_000 },
    )
    .toBe(1);

  const winnerPage = await salesPageAs(browser, winner);
  await winnerPage.getByRole("link", { name: new RegExp(title) }).click();
  await expect(winnerPage.getByRole("heading", { name: title })).toBeVisible();
  await expect(winnerPage.getByLabel("Winning amount")).toHaveText(/90,000/);
  await expect(winnerPage.getByRole("region", { name: "Contact" }).getByRole("link", { name: "+233241234567" })).toBeVisible();
  await winnerPage.getByRole("button", { name: "Confirm the Sale went through" }).click();
  await expect(winnerPage.getByText("You've confirmed.")).toBeVisible();

  const sellerPage = await salesPageAs(browser, auction.seller);
  const row = sellerPage.getByRole("link", { name: new RegExp(title) });
  await expect(row.getByText("Needs your confirmation")).toBeVisible();
  await row.click();
  await expect(sellerPage.getByRole("region", { name: "Contact" }).getByRole("link", { name: "+233207654321" })).toBeVisible();
  await sellerPage.getByRole("button", { name: "Confirm the Sale went through" }).click();
  await expect(sellerPage.getByRole("status").filter({ hasText: "It is Completed" })).toBeVisible();
});

test("either party can mark a Sale Fell Through with a reason, which the other sees", async ({ browser, request }) => {
  const title = `Fell Through Civic ${Date.now()}`;
  const auction = await listAuction(request, title, 24 * HOUR, { buyNowPrice: 9_000_000 });
  const winner = await createVerifiedUser(request, "esi");
  const winnerToken = await accessTokenFor(request, winner);
  const bought = await request.post(`/api/v1/auctions/${auction.id}/buy-now`, { headers: { Authorization: `Bearer ${winnerToken}` } });
  expect(bought.ok()).toBe(true);
  await expect
    .poll(async () => {
      const sales = await request.get("/api/v1/sales", { headers: { Authorization: `Bearer ${winnerToken}` } });
      return ((await sales.json()) as { items: unknown[] }).items.length;
    }, { timeout: 20_000 })
    .toBe(1);

  const sellerPage = await salesPageAs(browser, auction.seller);
  await sellerPage.getByRole("link", { name: new RegExp(title) }).click();
  await expect(sellerPage.getByRole("region", { name: "Contact" }).getByText("Hasn't added a phone number")).toBeVisible();
  await sellerPage.getByRole("button", { name: "It fell through" }).click();
  await sellerPage.getByRole("button", { name: "Mark Fell Through" }).click();
  await expect(sellerPage.getByText("Say why the Sale fell through")).toBeVisible();
  await sellerPage.getByLabel("Why didn't it go ahead?").fill("The buyer stopped answering calls.");
  await sellerPage.getByRole("button", { name: "Mark Fell Through" }).click();
  await expect(sellerPage.getByRole("status").filter({ hasText: "You marked this Sale Fell Through" })).toBeVisible();

  const winnerPage = await salesPageAs(browser, winner);
  await winnerPage.getByRole("link", { name: new RegExp(title) }).click();
  await expect(winnerPage.getByRole("status").filter({ hasText: "The Seller marked this Sale Fell Through" })).toContainText(
    "The buyer stopped answering calls.",
  );
  await expect(winnerPage.getByRole("button", { name: "Confirm the Sale went through" })).toHaveCount(0);
});
