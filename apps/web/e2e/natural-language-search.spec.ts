import { expect, test } from "@playwright/test";
import { createVerifiedUser, logIn } from "./support/accounts";
import { listAuction } from "./support/auctions";

test("a buyer searches in their own words on the browse page, sees how it was understood, and edits the filters", async ({ page, request }) => {
  const marker = `nlsearch${Date.now()}`;
  const title = `Corolla ${marker}`;
  await listAuction(request, title);
  const buyer = await createVerifiedUser(request, "buyer");
  // What the (fake) model makes of the query; the server resolves "Kumasi" to its region.
  const scripted = await request.post("/api/v1/__test__/ai/script", {
    data: {
      reply: {
        filters: { q: marker, make: "Toyota", bodyType: ["SEDAN"] },
        places: ["Kumasi"],
        ending: null,
        sort: null,
        unrecognized: ["for my uncle"],
      },
      feature: "NATURAL_LANGUAGE_SEARCH",
    },
  });
  expect(scripted.status()).toBe(204);

  await logIn(page, buyer);
  await page.goto("/auctions");
  // The page load restores the session first; until then the box can't tell who is searching.
  await expect(page.getByRole("banner").getByRole("link", { name: "Ama" })).toBeVisible();

  await page.getByLabel("Search in your own words").fill(`Toyota saloon ${marker} in Kumasi for my uncle`);
  await page.getByRole("search").filter({ has: page.getByLabel("Search in your own words") }).getByRole("button", { name: "Search" }).click();

  // The understood filters become the page's URL, so the search can be shared or bookmarked.
  await expect(page).toHaveURL(/[?&]make=Toyota(&|$)/);
  await expect(page).toHaveURL(/[?&]region=ASHANTI(&|$)/);
  const toolbar = page.getByRole("region", { name: "Filters and sorting" });
  const results = page.getByRole("region", { name: "Results" });
  const filters = toolbar.getByRole("list", { name: "Filters" });
  await expect(filters.getByRole("button", { name: "Change filter: Make: Toyota" })).toBeVisible();
  await expect(filters.getByRole("button", { name: "Change filter: Sedan" })).toBeVisible();
  await expect(filters.getByRole("button", { name: "Change filter: Ashanti" })).toBeVisible();
  await expect(toolbar.getByRole("note", { name: "Not understood" })).toContainText("for my uncle");
  await expect(results.getByRole("article").filter({ hasText: title })).toBeVisible();

  // Removing a chip keeps the rest; editing one runs the new filters.
  await filters.getByRole("button", { name: "Remove filter: Ashanti" }).click();
  await expect(filters.getByRole("button", { name: /Ashanti/ })).toHaveCount(0);
  await expect(results.getByRole("article").filter({ hasText: title })).toBeVisible();

  await filters.getByRole("button", { name: "Change filter: Make: Toyota" }).click();
  await page.getByRole("form", { name: "Make" }).getByRole("textbox").fill("Honda");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(filters.getByRole("button", { name: "Change filter: Make: Honda" })).toBeVisible();
  await expect(results).toContainText("No Auctions match these filters");
});
