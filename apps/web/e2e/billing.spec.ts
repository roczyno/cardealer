import { expect, test } from "@playwright/test";
import { createVerifiedUser, logIn } from "./support/accounts";
import { accessTokenFor, createAuctionAs } from "./support/auctions";

const PHOTO = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

test("a Free Seller upgrades through checkout and immediately lists a second Auction", async ({ page, request }) => {
  const seller = await createVerifiedUser(request, "seller");
  await createAuctionAs(request, await accessTokenFor(request, seller), `First listing ${Date.now()}`);
  await logIn(page, seller);

  // At the Free limit, the sell page points to Billing.
  await page.goto("/sell");
  await page.getByRole("note").getByRole("link", { name: "upgrade your Plan" }).click();
  await expect(page).toHaveURL("/billing");
  const current = page.getByRole("region", { name: "Current Plan" });
  await expect(current).toContainText("Free");
  await expect(current).toContainText("1 of 1 Scheduled or Active Auction in use");

  // Checkout on (fake) Paystack, then back to the callback page.
  await page.getByRole("listitem", { name: "Standard Plan" }).getByRole("button", { name: "Buy Standard" }).click();
  await expect(page.getByRole("heading", { name: "Fake Paystack checkout" })).toBeVisible();
  await page.getByRole("button", { name: "Pay GH₵150.00" }).click();
  await expect(page).toHaveURL(/\/billing\/callback\?/);
  await expect(page.getByText("Payment received")).toBeVisible();
  await expect(page.getByText(/Your Standard Plan is active until/)).toBeVisible();

  // The second Auction goes straight through.
  await page.getByRole("link", { name: "List a car" }).click();
  await expect(page).toHaveURL("/sell");
  await expect(page.getByRole("note")).toHaveCount(0);
  const title = `Second listing ${Date.now()}`;
  await page.getByLabel("Add photos").setInputFiles({ name: "car.png", mimeType: "image/png", buffer: PHOTO });
  await expect(page.getByRole("list", { name: "Photos" }).getByRole("img")).toHaveCount(1);
  await page.getByRole("button", { name: "Next: Vehicle details" }).click();
  await page.getByLabel("Listing title", { exact: true }).fill(title);
  await page.getByLabel("Make", { exact: true }).fill("Kia");
  await page.getByLabel("Model", { exact: true }).fill("Picanto");
  await page.getByLabel("Year", { exact: true }).fill("2014");
  await page.getByLabel("Mileage (km)", { exact: true }).fill("61000");
  await page.getByLabel("Exterior colour", { exact: true }).fill("Red");
  await page.getByLabel("Transmission", { exact: true }).selectOption({ label: "Automatic" });
  await page.getByLabel("Fuel type", { exact: true }).selectOption({ label: "Petrol" });
  await page.getByLabel("Engine size (cc)", { exact: true }).fill("1000");
  await page.getByLabel("Body type", { exact: true }).selectOption({ label: "Hatchback" });
  await page.getByLabel("Description", { exact: true }).fill("Economical city car, one careful owner, no accidents.");
  await page.getByLabel("Region", { exact: true }).selectOption({ label: "Greater Accra" });
  await page.getByLabel("City or town", { exact: true }).selectOption("Tema");
  await page.getByRole("button", { name: "Next: Pricing and timing" }).click();
  await page.getByLabel("Starting Bid", { exact: true }).fill("20000");
  await page.getByRole("button", { name: "Next: Review and publish" }).click();
  await page.getByRole("button", { name: "Publish Auction" }).click();
  await expect(page).toHaveURL(/\/auctions\/[\w-]+$/);
  await expect(page.getByRole("heading", { name: title })).toBeVisible();

  // Billing shows the new Plan, the usage, and the receipt.
  await page.goto("/billing");
  await expect(page.getByRole("link", { name: "Ama" })).toBeVisible();
  await expect(current).toContainText("Standard");
  await expect(current).toContainText("2 of 5 Scheduled or Active Auctions in use");
  const payments = page.getByRole("table", { name: "Payments" });
  await expect(payments.getByRole("row").filter({ hasText: "Standard" })).toContainText("Paid");
  await payments.getByRole("link", { name: /Receipt for Standard/ }).click();
  const receipt = page.getByRole("article", { name: "Receipt" });
  await expect(receipt).toContainText("Standard Plan");
  await expect(receipt).toContainText("GH₵150.00");
  await expect(receipt).toContainText(seller.email);
});

test("a declined payment applies nothing", async ({ page, request }) => {
  const seller = await createVerifiedUser(request, "seller");
  await logIn(page, seller);
  await page.goto("/billing");

  await page.getByRole("listitem", { name: "Premium Plan" }).getByRole("button", { name: "Buy Premium" }).click();
  await page.getByRole("button", { name: "Decline payment" }).click();

  await expect(page).toHaveURL(/\/billing\/callback\?/);
  // Paystack sends no webhook for a decline: the page asks the server to verify, which finds it failed.
  await expect(page.getByRole("alert")).toContainText("The payment didn't go through. Paystack declined the payment.", {
    timeout: 20_000,
  });
  await page.getByRole("link", { name: "Back to billing" }).click();
  await expect(page.getByRole("region", { name: "Current Plan" })).toContainText("Free");
  await expect(page.getByRole("table", { name: "Payments" })).toContainText("Failed");
});
