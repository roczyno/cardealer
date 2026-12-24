import { expect, test, type Page } from "@playwright/test";
import { createVerifiedUser, logIn } from "./support/accounts";

/** A small PNG the browser can decode (the wizard resizes every photo before upload). */
const PHOTO = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);
const photo = (name: string) => ({ name, mimeType: "image/png", buffer: PHOTO });

/** Fills step 1 of the wizard with a valid Vehicle. */
async function fillVehicleDetails(page: Page, title: string) {
  await page.getByLabel("Listing title", { exact: true }).fill(title);
  await page.getByLabel("Make", { exact: true }).fill("Toyota");
  await page.getByLabel("Model", { exact: true }).fill("Hilux");
  await page.getByLabel("Year", { exact: true }).fill("2016");
  await page.getByLabel("Mileage (km)", { exact: true }).fill("142,000");
  await page.getByLabel("Exterior colour", { exact: true }).fill("White");
  await page.getByLabel("Transmission", { exact: true }).selectOption({ label: "Manual" });
  await page.getByLabel("Fuel type", { exact: true }).selectOption({ label: "Diesel" });
  await page.getByLabel("Engine size (cc)", { exact: true }).fill("2800");
  await page.getByLabel("Body type", { exact: true }).selectOption({ label: "Pickup" });
  await page.getByLabel("Description", { exact: true }).fill("Strong pickup, serviced every 10,000 km, new clutch this year.");
  await page.getByLabel("Worn tyres").check();
  await page.getByLabel("Region", { exact: true }).selectOption({ label: "Ashanti" });
  await page.getByLabel("City or town", { exact: true }).selectOption("Kumasi");
}

test("a Seller lists a car with photos, a second user bids live, and Buy Now closes the Auction", async ({ browser, page, request }) => {
  const title = `Hilux double cab ${Date.now()}`;
  const seller = await createVerifiedUser(request, "seller");
  await logIn(page, seller);

  // Step 1: two photos, resized and uploaded in the browser; the second becomes the cover.
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Sell a car" }).click();
  await expect(page.getByRole("heading", { name: "Step 1 of 4: Photos" })).toBeVisible();
  await page.getByLabel("Add photos").setInputFiles([photo("front.png"), photo("side.png")]);
  const photos = page.getByRole("list", { name: "Photos" }).getByRole("img");
  await expect(photos).toHaveCount(2);
  const second = await photos.nth(1).getAttribute("src");
  await page.getByRole("button", { name: "Make photo 2 the cover" }).click();
  await expect(photos.first()).toHaveAttribute("src", second as string);
  await page.getByRole("button", { name: "Next: Vehicle details" }).click();

  // Step 2: Vehicle details.
  await expect(page.getByRole("heading", { name: "Step 2 of 4: Vehicle details" })).toBeVisible();
  await fillVehicleDetails(page, title);
  await page.getByRole("button", { name: "Next: Pricing and timing" }).click();

  // Step 3: pricing; the default timing (open now, close in 7 days) stands.
  await page.getByLabel("Starting Bid", { exact: true }).fill("50,000");
  await page.getByLabel("Buy Now Price (optional)", { exact: true }).fill("90000");
  await page.getByRole("button", { name: "Next: Review and publish" }).click();

  // Step 4: review, then publish.
  const review = page.getByRole("region", { name: "Vehicle details" });
  await expect(review).toContainText(title);
  await expect(review).toContainText("2016 Toyota Hilux");
  await expect(review).toContainText("142,000 km");
  await expect(review).toContainText("Worn tyres");
  await expect(page.getByRole("region", { name: "Pricing and timing" })).toContainText("GH₵90,000");
  await expect(page.getByRole("list", { name: "Photos to publish" }).getByRole("img").first()).toHaveAttribute("src", second as string);
  await page.getByRole("button", { name: "Publish Auction" }).click();

  // The Seller's tab: the new Auction, live.
  await expect(page).toHaveURL(/\/auctions\/[\w-]+$/);
  const auctionUrl = page.url();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await expect(page.getByText("Your Auction is live")).toBeVisible();
  await expect(page.getByRole("status", { name: "Live updates" })).toHaveText("Live");
  await expect(page.getByRole("region", { name: "Photos" }).getByRole("img").first()).toHaveAttribute("src", second as string);
  await expect(page.getByRole("region", { name: "Specifications" })).toContainText("2,800 cc");
  await expect(page.getByRole("region", { name: "Seller" })).toContainText("Kumasi, Ashanti");
  const sellerPanel = page.getByRole("region", { name: "Bid panel" });
  await expect(sellerPanel.getByLabel("Starting Bid")).toHaveText("GH₵50,000");
  await expect(sellerPanel).toContainText("This is your Auction");

  // A second user, in their own browser, bids the next valid amount (pre-filled).
  const buyer = await createVerifiedUser(request, "buyer");
  const buyerContext = await browser.newContext();
  const buyerPage = await buyerContext.newPage();
  await logIn(buyerPage, buyer);
  await buyerPage.goto(auctionUrl);
  const buyerPanel = buyerPage.getByRole("region", { name: "Bid panel" });
  await expect(buyerPanel.getByLabel("Your Bid (GH₵)")).toHaveValue("50000");
  await buyerPanel.getByRole("button", { name: "Place Bid" }).click();
  await expect(buyerPanel).toContainText("You hold the highest Bid.");

  // The Seller's tab updates without a reload.
  await expect(sellerPanel.getByLabel("Current Bid")).toHaveText("GH₵50,000");
  await expect(sellerPanel).toContainText("1 Bid");
  await expect(sellerPanel).toContainText("GH₵50,100");
  await expect(page.getByRole("list", { name: "Bid history" }).getByRole("listitem")).toHaveCount(1);
  await expect(sellerPanel).toContainText("It has Bids, so it runs to its end time.");

  // Buy Now asks for confirmation, then closes the Auction for everyone.
  await buyerPanel.getByRole("button", { name: "Buy Now for GH₵90,000" }).click();
  const dialog = buyerPage.getByRole("alertdialog", { name: "Buy this car for GH₵90,000?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Buy Now for GH₵90,000" }).click();
  await expect(dialog).toBeHidden();
  await expect(buyerPanel).toContainText("You won this Auction with Buy Now.");

  await expect(sellerPanel).toContainText("This Auction has ended. Sold with Buy Now for GH₵90,000.");
  await expect(sellerPanel.getByLabel("Current Bid")).toHaveText("GH₵90,000");
  await expect(page.getByRole("list", { name: "Bid history" }).getByRole("listitem")).toHaveCount(2);

  // Each sees it in their own list.
  await buyerPage.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "My Bids" }).click();
  const myBid = buyerPage.getByRole("list", { name: "My Bids" }).getByRole("article").filter({ hasText: title });
  await expect(myBid).toContainText("Won");
  await expect(myBid).toContainText("GH₵90,000");

  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "My Auctions" }).click();
  const myAuction = page.getByRole("list", { name: "My Auctions" }).getByRole("article").filter({ hasText: title });
  await expect(myAuction).toContainText("Sold with Buy Now");
  await expect(myAuction).toContainText("GH₵90,000");
  await buyerContext.close();
});
