import { expect, test } from "@playwright/test";
import { listAuction } from "./support/auctions";

test("home page shows a new Auction under ending soon and newly listed", async ({ page, request }) => {
  const title = `Corolla ending soon ${Date.now()}`;
  // Just over the minimum duration, so it ends sooner than the other journeys' Auctions.
  await listAuction(request, title, 61 * 60 * 1000);

  await page.goto("/");

  for (const section of ["Ending soon", "Newly listed"]) {
    const rail = page.getByRole("region", { name: section });
    const card = rail.getByRole("article").filter({ hasText: title });
    await expect(card).toBeVisible();
    await expect(card).toContainText("GH₵50,000");
    await expect(card).toContainText("Kumasi, Ashanti");
    await expect(card).toContainText(/1h 0m left|59m \d\ds left|1h 1m left/);
    await expect(card.getByRole("link", { name: title })).toHaveAttribute("href", /\/auctions\/[\w-]+$/);
    // The Cover Photo, served from storage.
    await expect.poll(() => card.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);
  }
});
