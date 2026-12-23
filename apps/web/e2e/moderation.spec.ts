import { expect, test, type APIRequestContext, type Browser } from "@playwright/test";
import { createVerifiedUser, logIn, PASSWORD } from "./support/accounts";
import { accessTokenFor, listAuction } from "./support/auctions";

/** A new Admin (made through the test-only route, standing in for `pnpm admin:create`), logged in in its own browser. */
async function adminPage(browser: Browser, request: APIRequestContext) {
  const admin = await createVerifiedUser(request, "admin");
  const promoted = await request.post("/api/v1/__test__/me/admin", {
    headers: { Authorization: `Bearer ${await accessTokenFor(request, admin)}` },
  });
  expect(promoted.status()).toBe(204);
  const page = await (await browser.newContext()).newPage();
  await logIn(page, admin);
  return page;
}

test("a user reports an Auction and an Admin removes it from the Reports queue", async ({ page, browser, request }) => {
  const title = `Reported Corolla ${Date.now()}`;
  const auction = await listAuction(request, title);
  const reporter = await createVerifiedUser(request, "reporter");

  await logIn(page, reporter);
  await page.goto(`/auctions/${auction.id}`);
  await page.getByRole("button", { name: "Report this Auction" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Report this Auction" });
  await dialog.getByLabel("Reason").selectOption({ label: "Fraud or scam" });
  await dialog.getByLabel("Details").fill("The same photos are on another site with a different price.");
  await dialog.getByRole("button", { name: "Send Report" }).click();
  await expect(page.getByRole("status").filter({ hasText: "your Report was sent" })).toBeVisible();

  const admin = await adminPage(browser, request);
  await admin.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Admin" }).click();
  const report = admin.getByRole("list", { name: "Reports" }).getByRole("listitem").filter({ hasText: title });
  await expect(report).toContainText("Fraud or scam");
  await report.getByRole("button", { name: "Remove Auction" }).click();
  const confirm = admin.getByRole("alertdialog");
  await confirm.getByLabel("Reason").fill("The photos belong to a different car.");
  await confirm.getByRole("button", { name: "Remove Auction" }).click();
  await expect(report).toHaveCount(0);

  await admin.getByRole("link", { name: "Audit log" }).click();
  await expect(admin.getByRole("list", { name: "Audit log" })).toContainText(title);

  // The Auction says why, and is gone from public lists.
  await page.reload();
  await expect(page.getByText("CarDealer removed this Auction.")).toBeVisible();
  await expect(page.getByText("The photos belong to a different car.").first()).toBeVisible();
  const browse = await request.get("/api/v1/auctions", { params: { q: title } });
  expect(((await browse.json()) as { total: number }).total).toBe(0);
});

test("an Admin suspends a user: they are signed out and can't log in", async ({ page, browser, request }) => {
  const user = await createVerifiedUser(request, "mallory");
  await logIn(page, user);

  const admin = await adminPage(browser, request);
  await admin.goto("/admin/users");
  await admin.getByRole("textbox", { name: "Email or name" }).fill(user.email);
  await admin.getByRole("button", { name: "Search" }).click();
  const found = admin.getByRole("list", { name: "Users" }).getByRole("listitem");
  await expect(found).toHaveCount(1);
  await found.filter({ hasText: user.email }).getByRole("link", { name: "Ama Mensah" }).click();
  await admin.getByRole("button", { name: "Suspend" }).click();
  const confirm = admin.getByRole("alertdialog");
  await confirm.getByLabel("Reason").fill("Shill bidding.");
  await confirm.getByRole("button", { name: "Suspend user" }).click();
  await expect(admin.getByText(/^Suspended .*: Shill bidding\.$/)).toBeVisible();

  await page.reload();
  await expect(page.getByRole("banner").getByRole("link", { name: "Log in" })).toBeVisible();
  await page.goto("/login");
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByText("Your account is suspended")).toBeVisible();
});
