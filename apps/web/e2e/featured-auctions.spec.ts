import { expect, test } from "@playwright/test";
import { listAuction } from "./support/auctions";

const HOUR = 60 * 60 * 1000;

test("home page carousel shows Premium Sellers' Auctions, badged as Featured", async ({ page, request }) => {
  const featured = `Featured Land Cruiser ${Date.now()}`;
  const free = `Free Corolla ${Date.now()}`;
  // The carousel shows the 12 Featured Auctions ending soonest, and the e2e database outlives a run:
  // end soon enough to stay in it, but after the "Ending soon" journey's Auction so as not to push it out.
  await listAuction(request, featured, 3 * HOUR, { plan: "PREMIUM" });
  await listAuction(request, free);

  await page.goto("/");

  const carousel = page.getByRole("region", { name: "Featured Auctions" });
  const card = carousel.getByRole("article").filter({ hasText: featured });
  await expect(card).toBeVisible();
  await expect(card.getByText("Featured", { exact: true })).toBeVisible();
  await expect(carousel.getByRole("article").filter({ hasText: free })).toHaveCount(0);

  // Result cards elsewhere carry the badge too.
  const newlyListed = page.getByRole("region", { name: "Newly listed" });
  await expect(newlyListed.getByRole("article").filter({ hasText: featured }).getByText("Featured", { exact: true })).toBeVisible();
  await expect(newlyListed.getByRole("article").filter({ hasText: free })).toBeVisible();
  await expect(newlyListed.getByRole("article").filter({ hasText: free }).getByText("Featured", { exact: true })).toHaveCount(0);
});
