import { devices, expect, test, type Browser, type BrowserContextOptions } from "@playwright/test";
import { createVerifiedUser } from "./support/accounts";
import { listAuction } from "./support/auctions";

/** A fresh browser session logged in as `user`. */
async function logInAs(browser: Browser, user: { email: string; password: string }, options: BrowserContextOptions = {}) {
  const page = await (await browser.newContext(options)).newPage();
  await page.goto("/login");
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).not.toHaveURL(/\/login/);
  return page;
}

test("a buyer asks the Seller from the Auction page and they talk live, on a phone and a desktop", async ({ browser, request }) => {
  const title = `Message Corolla ${Date.now()}`;
  const auction = await listAuction(request, title);
  const buyer = await createVerifiedUser(request, "kofi");

  // The buyer, on a phone.
  const buyerPage = await logInAs(browser, buyer, { ...devices["Pixel 7"] });
  await buyerPage.goto(`/auctions/${auction.id}`);
  await buyerPage.getByRole("link", { name: "Ask the Seller" }).click();
  await expect(buyerPage).toHaveURL(/\/conversations\//);
  await expect(buyerPage.getByRole("status").filter({ hasText: "Live" })).toBeVisible();
  await buyerPage.getByLabel("Message", { exact: true }).fill("Is the price negotiable?");
  await buyerPage.getByLabel("Message", { exact: true }).press("Enter");
  const buyerMessages = buyerPage.getByRole("list", { name: "Messages" });
  await expect(buyerMessages).toContainText("Is the price negotiable?");
  await expect(buyerPage.getByLabel("Message", { exact: true })).toHaveValue("");

  // The Seller, on a desktop: the unread badge, the inbox grouped by Auction, then the Conversation.
  const sellerPage = await logInAs(browser, auction.seller);
  await sellerPage.getByRole("banner").getByRole("link", { name: "Messages, 1 unread" }).click();
  const group = sellerPage.getByRole("region", { name: title });
  await expect(group).toBeVisible();
  await expect(group).toContainText("Is the price negotiable?");
  await group.getByRole("link", { name: /1 unread/ }).click();
  await expect(sellerPage.getByRole("list", { name: "Messages" })).toContainText("Is the price negotiable?");
  await expect(sellerPage.getByRole("banner").getByRole("link", { name: "Messages", exact: true })).toBeVisible();

  // The reply reaches the buyer live, and the Seller sees it was read.
  await expect(sellerPage.getByRole("status").filter({ hasText: "Live" })).toBeVisible();
  await sellerPage.getByLabel("Message", { exact: true }).fill("A little. Come and see it first.");
  await sellerPage.getByRole("button", { name: "Send" }).click();
  await expect(buyerMessages).toContainText("A little. Come and see it first.");
  await expect(sellerPage.getByText("Seen")).toBeVisible();
});

test("Ask the Seller can open the Conversation with a question already written", async ({ browser, request }) => {
  const auction = await listAuction(request, `Draft Civic ${Date.now()}`);
  const buyer = await createVerifiedUser(request, "esi");
  const page = await logInAs(browser, buyer);

  await page.goto(`/auctions/${auction.id}/ask?draft=${encodeURIComponent("Does it have a spare key?")}`);

  await expect(page.getByLabel("Message", { exact: true })).toHaveValue("Does it have a spare key?");
  await expect(page).toHaveURL(/\/conversations\/[0-9a-f-]+\?draft=/);
});

test("the Seller doesn't see Ask the Seller on their own Auction", async ({ browser, request }) => {
  const auction = await listAuction(request, `Own Hilux ${Date.now()}`);
  const page = await logInAs(browser, auction.seller);

  await page.goto(`/auctions/${auction.id}`);

  await expect(page.getByRole("heading", { name: auction.title })).toBeVisible();
  await expect(page.getByRole("link", { name: "Ask the Seller" })).toHaveCount(0);
});

test("the Winner's Conversation opens with the Sale and is linked from the Sale page", async ({ browser, request }) => {
  const title = `Won Corolla ${Date.now()}`;
  const auction = await listAuction(request, title, undefined, { buyNowPrice: 9_000_000 });
  const winner = await createVerifiedUser(request, "ama");
  const login = await request.post("/api/v1/auth/login", { data: winner });
  const { accessToken } = (await login.json()) as { accessToken: string };
  const bought = await request.post(`/api/v1/auctions/${auction.id}/buy-now`, { headers: { Authorization: `Bearer ${accessToken}` } });
  expect(bought.ok(), await bought.text()).toBe(true);
  // The Sale, then its summary in the Conversation, come from background jobs just after the close.
  await expect
    .poll(async () => {
      const unread = await request.get("/api/v1/conversations/unread-count", { headers: { Authorization: `Bearer ${accessToken}` } });
      return ((await unread.json()) as { unreadTotal: number }).unreadTotal;
    }, { timeout: 20_000 })
    .toBe(1);

  const page = await logInAs(browser, winner);
  await page.goto("/sales");
  await page.getByRole("link", { name: new RegExp(title) }).click();
  await page.getByRole("region", { name: "Contact" }).getByRole("link", { name: /^Message / }).click();

  const summary = page.getByRole("list", { name: "Messages" }).getByRole("listitem");
  await expect(summary).toContainText(`won "${title}"`);
  await summary.getByRole("link", { name: "Open the Sale" }).click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
});
