import { expect, test } from "@playwright/test";
import { createVerifiedUser } from "./support/accounts";
import { accessTokenFor, createAuctionAs, subscribe } from "./support/auctions";

const PAGE_SIZE = 24;

test("a buyer searches, filters, sorts and pages through Auctions, all kept in the URL", async ({ page, request }) => {
  const marker = `browse${Date.now()}`;
  const seller = await createVerifiedUser(request, "seller");
  const token = await accessTokenFor(request, seller);
  await subscribe(request, token, "PREMIUM");
  await createAuctionAs(request, token, `Corolla ${marker} bargain`, { startingBid: 3_000_000 });
  await createAuctionAs(request, token, `Civic ${marker}`, { startingBid: 6_000_000, vehicle: { make: "Honda", model: "Civic" } });
  await createAuctionAs(request, token, `Corolla ${marker} premium`, { startingBid: 8_000_000 });

  // From the home page's search to the browse page.
  await page.goto("/");
  await page.getByRole("search", { name: "Search cars" }).getByRole("searchbox").fill(marker);
  await page.getByRole("search", { name: "Search cars" }).getByRole("button", { name: "Search" }).click();
  await expect(page).toHaveURL(`/auctions?q=${marker}`);
  const results = page.getByRole("region", { name: "Results" });
  await expect(results.getByRole("article")).toHaveCount(3);
  await expect(results).toContainText("3 Auctions");

  // Sorting.
  await page.getByLabel("Sort by").selectOption({ label: "Price: high to low" });
  await expect(page).toHaveURL(/sort=PRICE_DESC/);
  await expect(results.getByRole("article").first()).toContainText(`Corolla ${marker} premium`);

  // Adding a filter from the menu, then changing and removing its chip.
  const toolbar = page.getByRole("region", { name: "Filters and sorting" });
  await toolbar.getByRole("button", { name: "Add filter" }).click();
  await page.getByRole("list", { name: "Filters you can add" }).getByRole("button", { name: "Make" }).click();
  await page.getByRole("form", { name: "Make" }).getByRole("textbox").fill("Toyota");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/make=Toyota/);
  await expect(results.getByRole("article")).toHaveCount(2);
  await expect(results).not.toContainText(`Civic ${marker}`);

  // The URL alone brings the same results back (a shared link, or reload).
  await page.reload();
  await expect(toolbar.getByRole("button", { name: "Change filter: Make: Toyota" })).toBeVisible();
  await expect(page.getByLabel("Sort by")).toHaveValue("PRICE_DESC");
  await expect(results.getByRole("article")).toHaveCount(2);

  await toolbar.getByRole("button", { name: "Remove filter: Make: Toyota" }).click();
  await expect(results.getByRole("article")).toHaveCount(3);
  await expect(page).not.toHaveURL(/make=/);

  await toolbar.getByRole("button", { name: `Remove filter: “${marker}”` }).click();
  await expect(page.getByRole("search", { name: "Search Auctions" }).getByRole("searchbox")).toHaveValue("");
});

test("browse pages through results and works on a phone", async ({ page, request }) => {
  const marker = `paging${Date.now()}`;
  const seller = await createVerifiedUser(request, "seller");
  const token = await accessTokenFor(request, seller);
  await subscribe(request, token, "PREMIUM");
  for (let index = 1; index <= PAGE_SIZE + 1; index += 1) {
    await createAuctionAs(request, token, `Corolla ${marker} no ${index}`, { startingBid: index * 100_000 });
  }

  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/auctions?q=${marker}&sort=PRICE_ASC`);
  const results = page.getByRole("region", { name: "Results" });
  await expect(results.getByRole("article")).toHaveCount(PAGE_SIZE);
  await expect(results.getByText(`${PAGE_SIZE + 1} Auctions`)).toBeVisible();
  // Nothing wider than the screen.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

  const pages = page.getByRole("navigation", { name: "Pages" });
  await expect(pages).toContainText("Page 1 of 2");
  await pages.getByRole("link", { name: "Next" }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(results.getByRole("article")).toHaveCount(1);
  await expect(results.getByRole("article")).toContainText(`Corolla ${marker} no ${PAGE_SIZE + 1}`);
  await pages.getByRole("link", { name: "Previous" }).click();
  await expect(results.getByRole("article")).toHaveCount(PAGE_SIZE);
});
