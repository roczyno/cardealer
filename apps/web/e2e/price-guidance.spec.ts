import { expect, test, type APIRequestContext } from "@playwright/test";
import { createVerifiedUser, logIn } from "./support/accounts";
import { accessTokenFor, listAuction } from "./support/auctions";

const PHOTO = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

/** What the (fake) model answers next, for this feature only (other tests script other features in parallel). */
async function scriptEstimate(request: APIRequestContext, reply: { estimatedPrice: number; reasoning: string }) {
  const scripted = await request.post("/api/v1/__test__/ai/script", { data: { reply, feature: "PRICE_GUIDANCE" } });
  expect(scripted.status()).toBe(204);
}

/** A past sale: an Auction for this Vehicle that a buyer won with Buy Now. */
async function sold(request: APIRequestContext, vehicle: Record<string, unknown>, price: number) {
  const auction = await listAuction(request, `Sold ${String(vehicle.model)}`, undefined, { buyNowPrice: price, input: { vehicle } });
  const buyer = await createVerifiedUser(request, "kofi");
  const bought = await request.post(`/api/v1/auctions/${auction.id}/buy-now`, {
    headers: { Authorization: `Bearer ${await accessTokenFor(request, buyer)}` },
  });
  expect(bought.status(), await bought.text()).toBe(200);
}

test("a Seller gets suggested prices from comparable sales, labelled low confidence, and accepts them", async ({
  page,
  request,
}) => {
  // A model name of its own, so other journeys' sales are never comparables.
  const model = `Saga ${Date.now()}`;
  const vehicle = { make: "Proton", model, year: 2017, mileageKm: 80_000 };
  await sold(request, vehicle, 5_500_000);
  await sold(request, { ...vehicle, year: 2019 }, 6_500_000);
  const seller = await createVerifiedUser(request, "seller");
  await logIn(page, seller);
  await page.goto("/sell");

  await expect(page.getByRole("heading", { name: "Step 1 of 4: Photos" })).toBeVisible();
  await page.getByLabel("Add photos").setInputFiles({ name: "car.png", mimeType: "image/png", buffer: PHOTO });
  await expect(page.getByRole("list", { name: "Photos" }).getByRole("img")).toHaveCount(1);
  await page.getByRole("button", { name: "Next: Vehicle details" }).click();
  await expect(page.getByRole("heading", { name: "Step 2 of 4: Vehicle details" })).toBeVisible();
  await page.getByLabel("Listing title", { exact: true }).fill(`2018 Proton ${model}`);
  await page.getByLabel("Make", { exact: true }).fill("Proton");
  await page.getByLabel("Model", { exact: true }).fill(model);
  await page.getByLabel("Year", { exact: true }).fill("2018");
  await page.getByLabel("Mileage (km)", { exact: true }).fill("84,000");
  await page.getByLabel("Exterior colour", { exact: true }).fill("White");
  await page.getByLabel("Transmission", { exact: true }).selectOption({ label: "Manual" });
  await page.getByLabel("Fuel type", { exact: true }).selectOption({ label: "Petrol" });
  await page.getByLabel("Engine size (cc)", { exact: true }).fill("1300");
  await page.getByLabel("Body type", { exact: true }).selectOption({ label: "Sedan" });
  await page.getByLabel("Description", { exact: true }).fill("Reliable family saloon, serviced every 10,000 km.");
  await page.getByLabel("Region", { exact: true }).selectOption({ label: "Greater Accra" });
  await page.getByLabel("City or town", { exact: true }).selectOption("Tema");
  await page.getByRole("button", { name: "Next: Pricing and timing" }).click();
  await expect(page.getByRole("heading", { name: "Step 3 of 4: Pricing and timing" })).toBeVisible();

  const guidance = page.getByRole("region", { name: "Price guidance" });
  await scriptEstimate(request, { estimatedPrice: 60_000, reasoning: "Two similar Sagas sold here for GHS 55,000 and GHS 65,000." });
  await guidance.getByRole("button", { name: "Suggest prices" }).click();

  // Two comparables (median GHS 60,000) and an estimate of GHS 60,000: Starting Bid 70%, Buy Now 115%.
  await expect(guidance.getByRole("note", { name: "Low confidence" })).toContainText("Only 2 comparable sales");
  await expect(guidance).toContainText("Two similar Sagas sold here");
  await guidance.locator("summary").click();
  await expect(guidance.getByRole("list", { name: "Comparable sales" }).getByRole("listitem")).toHaveCount(2);

  // Suggestions change nothing until accepted.
  await expect(page.getByLabel("Starting Bid", { exact: true })).toHaveValue("");
  await guidance.getByRole("button", { name: "Use the suggested Starting Bid" }).click();
  await guidance.getByRole("button", { name: "Use the suggested Buy Now Price" }).click();
  await expect(page.getByLabel("Starting Bid", { exact: true })).toHaveValue("42000");
  await expect(page.getByLabel("Buy Now Price (optional)", { exact: true })).toHaveValue("69000");
  await expect(guidance.getByRole("button", { name: "Suggested Starting Bid used" })).toBeDisabled();

  await page.getByRole("button", { name: "Next: Review and publish" }).click();
  await expect(page.getByRole("region", { name: "Pricing and timing" })).toContainText("GH₵42,000");
});
