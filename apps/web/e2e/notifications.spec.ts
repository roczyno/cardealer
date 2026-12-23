import { expect, test, type APIRequestContext, type Browser } from "@playwright/test";
import { createVerifiedUser } from "./support/accounts";
import { listAuction } from "./support/auctions";

/** A fresh browser session logged in as `user`. */
async function logInAs(browser: Browser, user: { email: string; password: string }) {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/login");
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).not.toHaveURL(/\/login/);
  return page;
}

async function accessTokenOf(request: APIRequestContext, user: { email: string; password: string }) {
  const login = await request.post("/api/v1/auth/login", { data: user });
  expect(login.ok()).toBe(true);
  return ((await login.json()) as { accessToken: string }).accessToken;
}

async function bid(request: APIRequestContext, auctionId: string, accessToken: string, amount: number) {
  const placed = await request.post(`/api/v1/auctions/${auctionId}/bids`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    data: { amount },
  });
  expect(placed.status(), await placed.text()).toBe(201);
}

test("an outbid Bidder is told live, opens the notification and finds the Auction", async ({ browser, request }) => {
  const title = `Outbid Corolla ${Date.now()}`;
  const auction = await listAuction(request, title);
  const kofi = await createVerifiedUser(request, "kofi");
  const esi = await createVerifiedUser(request, "esi");
  await bid(request, auction.id, await accessTokenOf(request, kofi), 5_000_000);

  const page = await logInAs(browser, kofi);
  const banner = page.getByRole("banner");
  await expect(banner.getByRole("link", { name: "Notifications", exact: true })).toBeVisible();

  // Esi outbids Kofi while he is on the home page: the badge updates without a reload.
  await bid(request, auction.id, await accessTokenOf(request, esi), 5_100_000);
  await banner.getByRole("link", { name: "Notifications, 1 unread" }).click();

  const list = page.getByRole("list", { name: "Notifications" });
  await expect(list).toContainText(`You were outbid on ${title}`);
  await list.getByRole("link", { name: `You were outbid on ${title}, unread` }).click();

  await expect(page).toHaveURL(new RegExp(`/auctions/${auction.id}$`));
  await expect(banner.getByRole("link", { name: "Notifications", exact: true })).toBeVisible();
});

test("a user switches off email for one kind of notification", async ({ browser, request }) => {
  const ama = await createVerifiedUser(request, "ama");
  const page = await logInAs(browser, ama);

  await page.goto("/account#notifications");
  const settings = page.getByRole("list", { name: "Email notifications" });
  const outbid = settings.getByRole("checkbox", { name: "You were outbid" });
  await expect(outbid).toBeChecked();
  await outbid.uncheck();
  await expect(outbid).not.toBeChecked();
  await expect(outbid).toBeEnabled();

  await page.reload();
  await expect(page.getByRole("checkbox", { name: "You were outbid" })).not.toBeChecked();
  await expect(page.getByRole("checkbox", { name: "New messages" })).toBeChecked();
});
