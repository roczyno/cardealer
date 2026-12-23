import { expect, test } from "@playwright/test";
import { createVerifiedUser, logIn } from "./support/accounts";
import { listAuction } from "./support/auctions";

test("a user watches an Auction, finds it on their Watchlist and removes it; the Seller sees the watcher count", async ({
  browser,
  page,
  request,
}) => {
  const title = `Watched Corolla ${Date.now()}`;
  const auction = await listAuction(request, title);
  const ama = await createVerifiedUser(request, "ama");
  await logIn(page, ama);

  await page.goto(`/auctions/${auction.id}`);
  await page.getByRole("button", { name: "Watch", exact: true }).click();
  await expect(page.getByRole("button", { name: "Watching" })).toHaveAttribute("aria-pressed", "true");

  // The Seller sees one watcher on the Auction page and in My Auctions.
  const sellerPage = await (await browser.newContext()).newPage();
  await logIn(sellerPage, auction.seller);
  await sellerPage.goto(`/auctions/${auction.id}`);
  await expect(sellerPage.getByLabel("Watchers")).toHaveText("1 person watching");
  await sellerPage.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "My Auctions" }).click();
  await expect(sellerPage.getByRole("list", { name: "My Auctions" }).getByRole("article").filter({ hasText: title })).toContainText(
    "1 watching",
  );
  await sellerPage.context().close();

  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Watchlist" }).click();
  const watched = page.getByRole("list", { name: "Watchlist" }).getByRole("article").filter({ hasText: title });
  await expect(watched).toContainText("Starting Bid");

  await watched.getByRole("button", { name: `Remove ${title} from your Watchlist` }).click();
  await expect(watched).toHaveCount(0);
  await expect(page.getByText("Your Watchlist is empty.")).toBeVisible();
});
