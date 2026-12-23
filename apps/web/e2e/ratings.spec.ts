import { expect, test, type Browser } from "@playwright/test";
import { createVerifiedUser } from "./support/accounts";
import { listAuction } from "./support/auctions";

async function logInAs(browser: Browser, user: { email: string; password: string }) {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/login");
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("banner").getByRole("link", { name: "Sales" })).toBeVisible();
  return page;
}

test("the Winner and Seller confirm their Sale, rate each other, and the Seller's Reputation updates", async ({ browser, request }) => {
  // A long journey through two browsers and the background jobs.
  test.slow();
  const title = `Rated Corolla ${Date.now()}`;
  const auction = await listAuction(request, title, undefined, { buyNowPrice: 9_000_000 });
  const winner = await createVerifiedUser(request, "esi");
  const login = await request.post("/api/v1/auth/login", { data: winner });
  const { accessToken } = (await login.json()) as { accessToken: string };

  // Before any Sale, the Seller has no Ratings.
  const winnerPage = await logInAs(browser, winner);
  await winnerPage.goto(`/auctions/${auction.id}`);
  await expect(winnerPage.getByRole("region", { name: "Seller" }).getByRole("group", { name: "Reputation" })).toHaveText(
    "No Ratings yet",
  );

  // Win it with Buy Now. The Sale and its Conversation summary come from background jobs just after
  // (pg-boss polls, slower while the whole suite runs).
  const bought = await request.post(`/api/v1/auctions/${auction.id}/buy-now`, { headers: { Authorization: `Bearer ${accessToken}` } });
  expect(bought.ok(), await bought.text()).toBe(true);
  await expect
    .poll(
      async () => {
        const unread = await request.get("/api/v1/conversations/unread-count", { headers: { Authorization: `Bearer ${accessToken}` } });
        return ((await unread.json()) as { unreadTotal: number }).unreadTotal;
      },
      { timeout: 20_000 },
    )
    .toBe(1);

  // The Winner sees the Sale and the Conversation, then confirms.
  await winnerPage.goto("/sales");
  await winnerPage.getByRole("link", { name: new RegExp(title) }).click();
  await winnerPage.getByRole("region", { name: "Contact" }).getByRole("link", { name: /^Message / }).click();
  const summary = winnerPage.getByRole("list", { name: "Messages" }).getByRole("listitem");
  await expect(summary).toContainText(`won "${title}"`);
  await summary.getByRole("link", { name: "Open the Sale" }).click();
  await winnerPage.getByRole("button", { name: "Confirm the Sale went through" }).click();
  await expect(winnerPage.getByText("You've confirmed.")).toBeVisible();
  await expect(winnerPage.getByRole("region", { name: "Ratings" })).toHaveCount(0);

  // The Seller confirms: the Sale is Completed, and they rate the Winner.
  const sellerPage = await logInAs(browser, auction.seller);
  await sellerPage.goto("/sales");
  await sellerPage.getByRole("link", { name: new RegExp(title) }).click();
  await sellerPage.getByRole("button", { name: "Confirm the Sale went through" }).click();
  await expect(sellerPage.getByRole("status").filter({ hasText: "It is Completed" })).toBeVisible();
  const sellerRatings = sellerPage.getByRole("region", { name: "Ratings" });
  await sellerRatings.getByRole("button", { name: "Submit Rating" }).click();
  await expect(sellerRatings.getByText("Choose 1 to 5 stars")).toBeVisible();
  await sellerRatings.getByRole("radio", { name: "4 stars" }).check();
  await sellerRatings.getByLabel("Comment").fill("Paid in full and collected on time.");
  await sellerRatings.getByRole("button", { name: "Submit Rating" }).click();
  const sellersRating = sellerRatings.getByRole("group", { name: "Your Rating" });
  await expect(sellersRating.getByRole("img", { name: "4.0 out of 5 stars" })).toBeVisible();
  await expect(sellersRating).toContainText("Paid in full and collected on time.");
  await expect(sellersRating.getByRole("button", { name: "Edit your Rating" })).toBeVisible();

  // The Winner sees the Seller's Rating and rates the Seller back.
  await winnerPage.reload();
  const winnerRatings = winnerPage.getByRole("region", { name: "Ratings" });
  await expect(winnerRatings.getByRole("group", { name: "Their Rating" })).toContainText("Paid in full and collected on time.");
  await winnerRatings.getByRole("radio", { name: "5 stars" }).check();
  await winnerRatings.getByLabel("Comment").fill("Honest Seller, the car was exactly as described.");
  await winnerRatings.getByRole("button", { name: "Submit Rating" }).click();
  await expect(winnerRatings.getByRole("group", { name: "Your Rating" })).toContainText("exactly as described");

  // The Seller's Reputation now shows on their public profile and on the Auction.
  await winnerRatings.getByRole("link", { name: /profile$/ }).click();
  const reputation = winnerPage.getByRole("group", { name: "Reputation" });
  await expect(reputation.getByRole("img", { name: "5.0 out of 5 stars" })).toBeVisible();
  await expect(reputation).toContainText("(1 Rating)");
  await expect(reputation).toContainText("100% Completion Rate");
  await expect(winnerPage.getByRole("list", { name: "Recent Ratings" })).toContainText(
    "Honest Seller, the car was exactly as described.",
  );
  await winnerPage.goto(`/auctions/${auction.id}`);
  await expect(winnerPage.getByRole("region", { name: "Seller" }).getByRole("img", { name: "5.0 out of 5 stars" })).toBeVisible();
});
