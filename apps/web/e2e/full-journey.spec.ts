import { expect, test, type APIRequestContext, type Browser } from "@playwright/test";
import { createVerifiedUser } from "./support/accounts";
import { listAuction } from "./support/auctions";

// The full journey from listing to Ratings, through an Auction that closes at its end time after a
// bidding war with an Extension. Other journeys cover the rest of 6.4's list: selling through the wizard
// (marketplace.spec.ts), the listing assistant with faked AI (listing-assistant.spec.ts), upgrading a
// Plan (billing.spec.ts) and report and remove (moderation.spec.ts). See README "Testing".

async function signedInPage(browser: Browser, user: { email: string; password: string }) {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/login");
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("banner").getByRole("link", { name: "Sales" })).toBeVisible();
  return page;
}

/** Moves the Auction's end time to `seconds` from now (test-only route; real Auctions last an hour or more). */
async function endIn(request: APIRequestContext, auctionId: string, seconds: number) {
  const moved = await request.post(`/api/v1/__test__/auctions/${auctionId}/end-in`, { data: { seconds } });
  expect(moved.status(), await moved.text()).toBe(200);
}

test("a bidding war in the final minute extends the Auction; it closes at its end time, then a Sale and Ratings follow", async ({
  browser,
  request,
}) => {
  // Three browsers, a real close job and the after-close jobs.
  test.slow();
  const title = `Bidding war Corolla ${Date.now()}`;
  const auction = await listAuction(request, title);
  // A minute left: any Bid now falls inside the 2-minute Extension window.
  await endIn(request, auction.id, 60);

  const sellerPage = await signedInPage(browser, auction.seller);
  const esi = await signedInPage(browser, await createVerifiedUser(request, "esi"));
  const kofi = await signedInPage(browser, await createVerifiedUser(request, "kofi"));
  for (const page of [sellerPage, esi, kofi]) {
    await page.goto(`/auctions/${auction.id}`);
    await expect(page.getByRole("status", { name: "Live updates" })).toHaveText("Live");
  }
  const panel = (page: typeof esi) => page.getByRole("region", { name: "Bid panel" });
  await expect(panel(kofi).getByLabel("Time left")).toHaveText(/^(0m \d{2}s|1m 00s) left$/);

  // Esi bids with under a minute to go: the end time moves 2 minutes later for everyone, live.
  await panel(esi).getByRole("button", { name: "Place Bid" }).click();
  await expect(panel(esi)).toContainText("You hold the highest Bid.");
  await expect(panel(kofi).getByLabel("Current Bid")).toHaveText("GH₵50,000");
  await expect(panel(kofi).getByLabel("Time left")).toHaveText(/^[23]m \d+s left$/);

  // Kofi and Esi trade Bids; every page follows.
  await expect(panel(kofi).getByLabel("Your Bid (GH₵)")).toHaveValue("50100");
  await panel(kofi).getByRole("button", { name: "Place Bid" }).click();
  await expect(panel(kofi)).toContainText("You hold the highest Bid.");
  await expect(panel(esi).getByLabel("Current Bid")).toHaveText("GH₵50,100");
  await expect(panel(esi).getByLabel("Your Bid (GH₵)")).toHaveValue("50200");
  await panel(esi).getByRole("button", { name: "Place Bid" }).click();
  await expect(panel(esi)).toContainText("You hold the highest Bid.");
  await expect(panel(sellerPage).getByLabel("Current Bid")).toHaveText("GH₵50,200");
  await expect(panel(sellerPage)).toContainText("3 Bids");

  // The end time arrives: the server's close job ends it for everyone, Esi the Winner.
  await endIn(request, auction.id, 2);
  await expect(panel(esi)).toContainText("You won this Auction.", { timeout: 30_000 });
  await expect(panel(kofi)).toContainText("This Auction has ended. Sold for GH₵50,200.");
  await expect(panel(sellerPage)).toContainText("This Auction has ended. Sold for GH₵50,200.");
  await expect(panel(kofi).getByRole("button", { name: "Place Bid" })).toHaveCount(0);

  // The after-close job opens the Sale (pg-boss polls): both confirm it.
  await expect(async () => {
    await esi.goto("/sales");
    await expect(esi.getByRole("link", { name: new RegExp(title) })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await esi.getByRole("link", { name: new RegExp(title) }).click();
  await esi.getByRole("button", { name: "Confirm the Sale went through" }).click();
  await expect(esi.getByText("You've confirmed.")).toBeVisible();

  await sellerPage.goto("/sales");
  await sellerPage.getByRole("link", { name: new RegExp(title) }).click();
  await sellerPage.getByRole("button", { name: "Confirm the Sale went through" }).click();
  await expect(sellerPage.getByRole("status").filter({ hasText: "It is Completed" })).toBeVisible();

  // Both rate each other; the Seller's Reputation shows on their Auction.
  const sellerRatings = sellerPage.getByRole("region", { name: "Ratings" });
  await sellerRatings.getByRole("radio", { name: "5 stars" }).check();
  await sellerRatings.getByLabel("Comment").fill("Won fair and square, paid on collection.");
  await sellerRatings.getByRole("button", { name: "Submit Rating" }).click();
  await expect(sellerRatings.getByRole("group", { name: "Your Rating" })).toContainText("paid on collection");

  await esi.reload();
  const esiRatings = esi.getByRole("region", { name: "Ratings" });
  await esiRatings.getByRole("radio", { name: "4 stars" }).check();
  await esiRatings.getByLabel("Comment").fill("Good car, a little late to the handover.");
  await esiRatings.getByRole("button", { name: "Submit Rating" }).click();
  await expect(esiRatings.getByRole("group", { name: "Your Rating" })).toContainText("late to the handover");

  await kofi.reload();
  await expect(kofi.getByRole("region", { name: "Seller" }).getByRole("img", { name: "4.0 out of 5 stars" })).toBeVisible();
});
