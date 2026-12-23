import { expect, test, type Page } from "@playwright/test";
import { createVerifiedUser, logIn } from "./support/accounts";
import { accessTokenFor } from "./support/auctions";

/** The header's visible links and buttons, each with its box: they should sit on one row, side by side. */
async function headerItems(page: Page) {
  return page.getByRole("banner").evaluate((header) =>
    [...header.querySelectorAll<HTMLElement>("a, button")]
      .filter((element) => element.offsetParent !== null)
      .map((element) => {
        const { left, right, top, bottom } = element.getBoundingClientRect();
        // A label that wraps has text boxes on more than one line.
        const lineTops: number[] = [];
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const text = document.createRange();
          text.selectNodeContents(node);
          for (const rect of text.getClientRects()) if (rect.width > 1) lineTops.push(Math.round(rect.top));
        }
        return { name: element.textContent?.trim() ?? "", left, right, top, bottom, lines: new Set(lineTops).size };
      }),
  );
}

test("the signed-in desktop header fits on one row at 1280px, Admin link included", async ({ page, request }) => {
  const admin = await createVerifiedUser(request, "admin");
  const promoted = await request.post("/api/v1/__test__/me/admin", {
    headers: { Authorization: `Bearer ${await accessTokenFor(request, admin)}` },
  });
  expect(promoted.status()).toBe(204);
  await page.setViewportSize({ width: 1280, height: 800 });
  await logIn(page, admin);
  const header = page.getByRole("banner");
  await expect(header.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Admin" })).toBeVisible();

  const box = await header.boundingBox();
  expect(box?.height).toBeLessThanOrEqual(65);
  const items = await headerItems(page);
  expect(items.map((item) => item.name)).toEqual(expect.arrayContaining(["Sell a car", "My Auctions", "Admin", "Log out"]));
  for (const item of items) {
    expect(item.top, item.name).toBeGreaterThanOrEqual(0);
    expect(item.bottom, item.name).toBeLessThanOrEqual(64);
    expect(item.right, item.name).toBeLessThanOrEqual(1280);
  }
  const byLeft = [...items].sort((a, b) => a.left - b.left);
  for (const [previous, item] of byLeft.slice(1).map((item, i) => [byLeft[i], item] as const)) {
    expect(item.left, `${previous?.name} overlaps ${item.name}`).toBeGreaterThanOrEqual(previous?.right ?? 0);
  }
  expect(items.filter((item) => item.lines > 1).map((item) => item.name)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);

  // Narrower than that, the signed-in header uses the menu, as on a phone.
  await page.setViewportSize({ width: 1200, height: 800 });
  await expect(header.getByRole("navigation", { name: "Main" })).toBeHidden();
  await header.getByRole("button", { name: "Open menu" }).click();
  await expect(header.getByRole("navigation", { name: "Mobile" }).getByRole("link", { name: "My Auctions" })).toBeVisible();
});
