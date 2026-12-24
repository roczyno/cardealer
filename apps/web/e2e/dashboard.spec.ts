import { expect, test } from "@playwright/test";
import { createVerifiedUser, logIn } from "./support/accounts";
import { accessTokenFor, listAuction } from "./support/auctions";

test("a Seller sees views and Bids for their Auction; a Bidder sees they are winning", async ({ browser, page, request }) => {
  const title = `Dashboard Corolla ${Date.now()}`;
  const auction = await listAuction(request, title);

  // Kofi opens the Auction page (one view) and bids.
  const kofi = await createVerifiedUser(request, "kofi");
  await logIn(page, kofi);
  await page.goto(`/auctions/${auction.id}`);
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  const bid = await request.post(`/api/v1/auctions/${auction.id}/bids`, {
    headers: { Authorization: `Bearer ${await accessTokenFor(request, kofi)}` },
    data: { amount: 5_000_000 },
  });
  expect(bid.status(), await bid.text()).toBe(201);

  // The Seller's dashboard: totals, the Auction's charts and its row.
  const sellerPage = await (await browser.newContext()).newPage();
  await logIn(sellerPage, auction.seller);
  await sellerPage.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Dashboard" }).click();
  await expect(sellerPage.getByLabel("Selling totals")).toContainText("Views1");
  await expect(sellerPage.getByLabel("Selling totals")).toContainText("Bids1");
  await expect(sellerPage.getByRole("img", { name: "Views per day" })).toBeVisible();
  await expect(sellerPage.getByRole("img", { name: "Bids per day" })).toBeVisible();
  const row = sellerPage.getByRole("table", { name: "Your Auctions" }).getByRole("row", { name: title });
  await expect(row.getByRole("cell")).toHaveText(["1", "1", "1", "GH₵50,000"]);
  await sellerPage.context().close();

  // Kofi's Bidding dashboard: winning on that Auction.
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Dashboard" }).click();
  await page.getByRole("tab", { name: "Bidding" }).click();
  await expect(page.getByLabel("Bidding totals")).toContainText("Winning1");
  const active = page.getByRole("list", { name: "Active Bids" }).getByRole("article").filter({ hasText: title });
  await expect(active).toContainText("Winning");
  await expect(active).toContainText("GH₵50,000");
});
