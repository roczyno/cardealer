import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { createVerifiedUser, logIn } from "./support/accounts";
import { accessTokenFor, listAuction } from "./support/auctions";

// Automated WCAG 2.1 AA checks (axe) on the main pages. Keyboard journeys live in keyboard.spec.ts.

async function expectNoViolations(page: Page, { exclude = [] as string[] } = {}) {
  // Mid-animation colours (a dialog fading in) are not what users read: wait for finite animations.
  await page.waitForFunction(() =>
    document.getAnimations().every((animation) => animation.playState !== "running" || animation.effect?.getTiming().iterations === Infinity),
  );
  let builder = new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]);
  for (const selector of exclude) builder = builder.exclude(selector);
  const { violations } = await builder.analyze();
  const summary = violations.map(({ id, help, nodes }) => ({
    id,
    help,
    nodes: nodes.map((node) => ({ target: node.target.join(" "), html: node.html.slice(0, 160), why: node.failureSummary })),
  }));
  expect(summary, `axe violations on ${page.url()}`).toEqual([]);
}

test("public pages: home, browse, an Auction, a profile, log in, sign up and not found", async ({ page, request }) => {
  const title = `Axe Corolla ${Date.now()}`;
  const auction = await listAuction(request, title, 24 * 60 * 60 * 1000, { buyNowPrice: 9_000_000 });

  await page.goto("/");
  await expect(page.getByTestId("api-status")).toHaveText("Operational");
  await expectNoViolations(page);

  await page.goto(`/auctions?q=${encodeURIComponent(title)}`);
  await expect(page.getByRole("link", { name: new RegExp(title) }).first()).toBeVisible();
  await expectNoViolations(page);

  await page.goto(`/auctions/${auction.id}`);
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expectNoViolations(page);

  const sellerId = (await (await request.get(`/api/v1/auctions/${auction.id}`)).json()).seller.id as string;
  await page.goto(`/users/${sellerId}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expectNoViolations(page);

  for (const path of ["/login", "/signup", "/forgot-password", "/no-such-page"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectNoViolations(page);
  }
});

test("signed-in pages: account, sell, my lists, Sales, Messages, notifications and billing", async ({ page, request }) => {
  const user = await createVerifiedUser(request);
  await logIn(page, user);

  for (const path of ["/account", "/sell", "/my-auctions", "/my-bids", "/watchlist", "/sales", "/conversations", "/notifications", "/billing"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("banner").getByRole("link", { name: "Ama" })).toBeVisible();
    await expectNoViolations(page);
  }
});

test("the Buy Now dialog, a Sale and its Conversation", async ({ page, request }) => {
  const title = `Axe Sale ${Date.now()}`;
  const auction = await listAuction(request, title, 24 * 60 * 60 * 1000, { buyNowPrice: 9_000_000 });
  const buyer = await createVerifiedUser(request, "kofi");
  await logIn(page, buyer);

  await page.goto(`/auctions/${auction.id}`);
  await page.getByRole("button", { name: /Buy Now for/ }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await expectNoViolations(page);
  await page.getByRole("alertdialog").getByRole("button", { name: /Buy Now for/ }).click();
  await expect(page.getByRole("alertdialog")).toBeHidden();

  // The Sale is opened by a background job just after the close.
  const token = await accessTokenFor(request, buyer);
  await expect
    .poll(
      async () => {
        const sales = await request.get("/api/v1/sales", { headers: { Authorization: `Bearer ${token}` } });
        return ((await sales.json()) as { items: unknown[] }).items.length;
      },
      { timeout: 20_000 },
    )
    .toBe(1);
  await page.goto("/sales");
  await expect(page.getByRole("link", { name: new RegExp(title) })).toBeVisible();
  await expectNoViolations(page);
  await page.getByRole("link", { name: new RegExp(title) }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expectNoViolations(page);

  await page.goto(`/auctions/${auction.id}/ask`);
  await expect(page.getByLabel("Message", { exact: true })).toBeVisible();
  await expectNoViolations(page);
});
