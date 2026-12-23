import { expect, test, type Locator, type Page } from "@playwright/test";
import { createVerifiedUser, PASSWORD } from "./support/accounts";
import { listAuction } from "./support/auctions";

// The main flows with the keyboard alone: every step is reached with Tab and used with Enter, Space or
// Escape, and the focused control always shows a visible focus indicator.

/** Presses Tab (or Shift+Tab) until `target` has focus, failing after `max` presses. */
async function tabTo(page: Page, target: Locator, { max = 60, backwards = false } = {}) {
  for (let presses = 0; presses < max; presses += 1) {
    if (await target.evaluate((element) => element === document.activeElement).catch(() => false)) {
      await expectVisibleFocus(page);
      return;
    }
    await page.keyboard.press(backwards ? "Shift+Tab" : "Tab");
  }
  throw new Error(`Could not reach ${target.toString()} with the keyboard`);
}

/** The focused element (or its ::after overlay, e.g. a card's stretched link) draws an outline or a focus ring. */
async function expectVisibleFocus(page: Page) {
  const indicator = await page.evaluate(() => {
    const element = document.activeElement;
    if (!element || element === document.body) return "none";
    for (const pseudo of [null, "::after"]) {
      const style = getComputedStyle(element, pseudo);
      if (style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0) return "outline";
      if (style.boxShadow && style.boxShadow !== "none") return "ring";
    }
    return "none";
  });
  expect(indicator, "the focused control shows where focus is").not.toBe("none");
}

test("skip link jumps past the header to the page content", async ({ page }) => {
  await page.goto("/auctions");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await page.keyboard.press("Enter");

  await expect(page.locator("main")).toBeFocused();
  await page.keyboard.press("Tab");
  // The next stop is inside the page, not the header.
  expect(await page.evaluate(() => document.activeElement?.closest("main") !== null)).toBe(true);
});

test("a visitor logs in with the keyboard and lands back where they started", async ({ page, request }) => {
  const user = await createVerifiedUser(request);
  await page.goto("/");
  await expect(page.getByTestId("api-status")).toHaveText("Operational");

  await tabTo(page, page.getByRole("banner").getByRole("link", { name: "Log in" }));
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: /log in/i })).toBeVisible();

  await tabTo(page, page.getByLabel("Email"));
  await page.keyboard.type(user.email);
  await tabTo(page, page.getByLabel("Password", { exact: true }));
  await page.keyboard.type(PASSWORD);
  await page.keyboard.press("Enter");

  await expect(page.getByRole("banner").getByRole("link", { name: "Ama" })).toBeVisible();
});

test("a Bidder places a Bid and opens and dismisses Buy Now with the keyboard", async ({ page, request }) => {
  const title = `Keyboard Corolla ${Date.now()}`;
  const auction = await listAuction(request, title, 24 * 60 * 60 * 1000, { buyNowPrice: 9_000_000 });
  const bidder = await createVerifiedUser(request, "kofi");
  await page.goto(`/login?returnTo=${encodeURIComponent(`/auctions/${auction.id}`)}`);
  await page.getByLabel("Email").fill(bidder.email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Password", { exact: true }).press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();

  const panel = page.getByRole("region", { name: "Bid panel" });
  await tabTo(page, panel.getByLabel("Your Bid (GH₵)"));
  await page.keyboard.press("Enter");
  // The form gives way to the outcome, which takes focus.
  await expect(panel.getByRole("status")).toHaveText("You hold the highest Bid.");
  await expect(panel.getByRole("status")).toBeFocused();

  const buyNow = panel.getByRole("button", { name: /Buy Now for/ });
  await tabTo(page, buyNow);
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("alertdialog", { name: /Buy this car/ });
  await expect(dialog).toBeVisible();
  // Focus is trapped in the dialog and starts on the safe choice.
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: /Buy Now for/ })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");

  await expect(dialog).toBeHidden();
  await expect(buyNow).toBeFocused();
});

test("the mobile menu opens, is navigated and closes with the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/");

  await tabTo(page, page.getByRole("button", { name: "Open menu" }));
  await page.keyboard.press("Enter");
  const menu = page.getByRole("navigation", { name: "Mobile" });
  await tabTo(page, menu.getByRole("link", { name: "Auctions" }));
  await page.keyboard.press("Enter");

  await expect(page).toHaveURL(/\/auctions$/);
  await expect(menu).toBeHidden();
});

test("a visitor searches from the home page and opens an Auction with the keyboard", async ({ page, request }) => {
  const title = `Keyboard search Pathfinder ${Date.now()}`;
  const auction = await listAuction(request, title);
  await page.goto("/");

  const search = page.getByRole("search", { name: "Search cars" }).getByRole("searchbox");
  await tabTo(page, search);
  await page.keyboard.type(title);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/auctions\?q=/);

  await tabTo(page, page.getByRole("link", { name: new RegExp(title) }).first());
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/auctions/${auction.id}$`));
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
});

test("a buyer asks the Seller and sends a message with the keyboard", async ({ page, request }) => {
  const title = `Keyboard message Fit ${Date.now()}`;
  const auction = await listAuction(request, title);
  const buyer = await createVerifiedUser(request, "esi");
  await page.goto(`/login?returnTo=${encodeURIComponent(`/auctions/${auction.id}`)}`);
  await page.getByLabel("Email").fill(buyer.email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Password", { exact: true }).press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();

  await tabTo(page, page.getByRole("link", { name: "Ask the Seller" }));
  await page.keyboard.press("Enter");
  const box = page.getByLabel("Message", { exact: true });
  await tabTo(page, box);
  await page.keyboard.type("Can I see it on Saturday?");
  await page.keyboard.press("Enter");

  await expect(page.getByRole("list", { name: "Messages" })).toContainText("Can I see it on Saturday?");
  await expect(box).toHaveValue("");
});
