import { expect, test, type APIRequestContext } from "@playwright/test";
import { createVerifiedUser } from "./support/accounts";
import { listAuction } from "./support/auctions";

/** What the (fake) model answers next, for this feature only (other tests script other features in parallel). */
async function scriptAnswer(request: APIRequestContext, reply: object) {
  const scripted = await request.post("/api/v1/__test__/ai/script", { data: { reply, feature: "ASK_ABOUT_CAR" } });
  expect(scripted.status()).toBe(204);
}

test("a buyer asks about the car, sees what the answer is based on, and hands an unanswered question to the Seller", async ({
  page,
  request,
}) => {
  const auction = await listAuction(request, `Ask Corolla ${Date.now()}`);
  const buyer = await createVerifiedUser(request, "ama");

  await page.goto("/login");
  await page.getByLabel("Email").fill(buyer.email);
  await page.getByLabel("Password", { exact: true }).fill(buyer.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto(`/auctions/${auction.id}`);

  const panel = page.getByRole("region", { name: "Ask about this car" });
  await scriptAnswer(request, { outcome: "ANSWERED", answer: "The Seller records 84,000 km.", fields: ["MILEAGE"], photos: [1] });
  await panel.getByLabel("Your question").fill("How many km has it done?");
  await panel.getByRole("button", { name: "Ask" }).click();
  const answer = panel.getByRole("region", { name: "Answer" });
  await expect(answer).toContainText("The Seller records 84,000 km.");
  const sources = answer.getByRole("list", { name: "Sources" });
  await expect(sources).toContainText("Mileage");
  await expect(sources).toContainText("Photo 1");
  await expect(answer.getByRole("link", { name: "Ask the Seller" })).toHaveCount(0);

  await scriptAnswer(request, {
    outcome: "NOT_IN_AUCTION",
    answer: "The Auction doesn't say whether you can inspect it on Saturday. You can ask the Seller.",
    fields: [],
    photos: [],
  });
  await panel.getByLabel("Your question").fill("Can I inspect it on Saturday?");
  await panel.getByLabel("Your question").press("Enter");
  await expect(answer).toContainText("doesn't say whether you can inspect it on Saturday");
  await answer.getByRole("link", { name: "Ask the Seller" }).click();

  await expect(page).toHaveURL(/\/conversations\//);
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue("Can I inspect it on Saturday?");
});

test("the Seller doesn't see Ask about this car on their own Auction", async ({ page, request }) => {
  const auction = await listAuction(request, `Own Corolla ${Date.now()}`);

  await page.goto("/login");
  await page.getByLabel("Email").fill(auction.seller.email);
  await page.getByLabel("Password", { exact: true }).fill(auction.seller.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto(`/auctions/${auction.id}`);

  await expect(page.getByRole("heading", { name: /Own Corolla/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "Ask about this car" })).toHaveCount(0);
});
