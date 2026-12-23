import { expect, test } from "@playwright/test";
import { logIn } from "./support/accounts";
import { listAuction } from "./support/auctions";

test("a Seller with an open Auction is told what to settle, then deletes their account once it is closed", async ({ page, request }) => {
  const title = `Deletion ${Date.now()}`;
  const { id, seller } = await listAuction(request, title);
  await logIn(page, seller);

  await page.goto("/account");
  const section = page.getByRole("region", { name: "Delete account" });
  await section.getByLabel("Your password").fill("not my password");
  await section.getByRole("button", { name: "Delete my account" }).click();
  await expect(section.getByText("Your password is incorrect.")).toBeVisible();

  await section.getByLabel("Your password").fill(seller.password);
  await section.getByRole("button", { name: "Delete my account" }).click();
  const blockers = section.getByRole("alert");
  await expect(blockers).toContainText("Settle these first");
  await expect(blockers.getByRole("link", { name: title })).toHaveAttribute("href", `/auctions/${id}`);

  // Closing it before the first Bid settles it.
  const closed = await request.post(`/api/v1/auctions/${id}/close`, { headers: { Authorization: `Bearer ${seller.accessToken}` } });
  expect(closed.ok()).toBe(true);
  await section.getByRole("button", { name: "Delete my account" }).click();

  await expect(page).toHaveURL(/\/\?account=deleted$/);
  await expect(page.getByRole("status").filter({ hasText: "Your account has been deleted" })).toBeVisible();
  await expect(page.getByRole("banner").getByRole("link", { name: "Log in" })).toBeVisible();

  // The Auction stays, its Seller shown as "Deleted user".
  await page.goto(`/auctions/${id}`);
  await expect(page.getByText("Deleted user").first()).toBeVisible();

  const login = await request.post("/api/v1/auth/login", { data: { email: seller.email, password: seller.password } });
  expect(login.status()).toBe(401);
});
