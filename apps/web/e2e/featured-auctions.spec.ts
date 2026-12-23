import { expect, test } from "@playwright/test";
import { listAuction } from "./support/auctions";

const MINUTE = 60 * 1000;

test("home page carousel shows Premium Sellers' Auctions, badged as Featured", async ({ page, request }) => {
  const featured = `Featured Land Cruiser ${Date.now()}`;
  const free = `Free Corolla ${Date.now()}`;
  // Just over the minimum duration, so they end sooner than the other journeys' Auctions.
  await listAuction(request, featured, 61 * MINUTE, { plan: "PREMIUM" });
  await listAuction(request, free, 61 * MINUTE);

  await page.goto("/");

  const carousel = page.getByRole("region", { name: "Featured Auctions" });
  const card = carousel.getByRole("article").filter({ hasText: featured });
  await expect(card).toBeVisible();
  await expect(card.getByText("Featured", { exact: true })).toBeVisible();
  await expect(carousel.getByRole("article").filter({ hasText: free })).toHaveCount(0);

  const endingSoon = page.getByRole("region", { name: "Ending soon" });
  await expect(endingSoon.getByRole("article").filter({ hasText: featured }).getByText("Featured", { exact: true })).toBeVisible();
  await expect(endingSoon.getByRole("article").filter({ hasText: free }).getByText("Featured", { exact: true })).toHaveCount(0);
});
