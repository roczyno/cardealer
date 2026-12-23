import { expect, test } from "@playwright/test";
import { createVerifiedUser, logIn } from "./support/accounts";
import { accessTokenFor, createAuctionAs } from "./support/auctions";

const PHOTO = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

test("the wizard explains problems inline and keeps a local draft across a reload", async ({ page, request }) => {
  const seller = await createVerifiedUser(request, "seller");
  await logIn(page, seller);
  await page.goto("/sell");

  // Photos come first, and are required.
  await expect(page.getByRole("heading", { name: "Step 1 of 4: Photos" })).toBeVisible();
  await page.getByRole("button", { name: "Next: Vehicle details" }).click();
  await expect(page.getByText("Add at least one photo")).toBeVisible();
  await page.getByLabel("Add photos").setInputFiles({ name: "car.png", mimeType: "image/png", buffer: PHOTO });
  await expect(page.getByRole("list", { name: "Photos" }).getByRole("img")).toHaveCount(1);
  await page.getByRole("button", { name: "Next: Vehicle details" }).click();

  // Nothing filled in: the step says what's missing, field by field, and doesn't move on.
  await expect(page.getByRole("heading", { name: "Step 2 of 4: Vehicle details" })).toBeVisible();
  await page.getByRole("button", { name: "Next: Pricing and timing" }).click();
  await expect(page.getByRole("heading", { name: "Step 2 of 4: Vehicle details" })).toBeVisible();
  await expect(page.getByText("Use at least 5 characters for the title", { exact: true })).toBeVisible();
  await expect(page.getByText("Enter the make", { exact: true })).toBeVisible();
  await expect(page.getByText("Enter the year", { exact: true })).toBeVisible();
  await expect(page.getByText("Choose a region", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Listing title", { exact: true })).toBeFocused();

  await page.getByLabel("Make", { exact: true }).fill("Toyota");
  await page.getByLabel("Year", { exact: true }).fill("2041");
  await page.getByLabel("Year", { exact: true }).blur();
  await expect(page.getByText(/Enter a year up to \d{4}/)).toBeVisible();
  await page.getByLabel("Year", { exact: true }).fill("2015");
  await page.getByLabel("Description", { exact: true }).fill("Too short");
  await page.getByLabel("Description", { exact: true }).blur();
  await expect(page.getByText("Use at least 20 characters for the description")).toBeVisible();
  await page.getByLabel("Region", { exact: true }).selectOption({ label: "Volta" });
  await page.getByLabel("City or town", { exact: true }).selectOption("Ho");
  await expect(page.getByText(/Draft saved on this device/)).toBeVisible();
  // The draft is saved shortly after each change.
  await expect
    .poll(() => page.evaluate(() => Object.values(localStorage).some((draft) => draft.includes('"city":"Ho"'))))
    .toBe(true);

  // The draft survives a reload.
  await page.reload();
  await expect(page.getByLabel("Make", { exact: true })).toHaveValue("Toyota");
  await expect(page.getByLabel("Year", { exact: true })).toHaveValue("2015");
  await expect(page.getByLabel("City or town", { exact: true })).toHaveValue("Ho");
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("list", { name: "Photos" }).getByRole("img")).toHaveCount(1);

  // Discarding it starts over.
  await page.getByRole("button", { name: "Discard draft" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Discard draft" }).click();
  await expect(page.getByRole("heading", { name: "Step 1 of 4: Photos" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Photos" }).getByRole("img")).toHaveCount(0);
  await expect(page.getByLabel("Make", { exact: true })).toHaveValue("");
  await page.reload();
  await expect(page.getByLabel("Make", { exact: true })).toHaveValue("");
});

test("a Free Seller at their Plan limit is told why publishing failed and where to upgrade", async ({ page, request }) => {
  const seller = await createVerifiedUser(request, "seller");
  await createAuctionAs(request, await accessTokenFor(request, seller), `Already listed ${Date.now()}`);
  await logIn(page, seller);
  await page.goto("/sell");
  await expect(page.getByRole("note")).toContainText("Your Free Plan allows 1 open Auction at a time");

  // Photos are required.
  await page.getByRole("button", { name: "Next: Vehicle details" }).click();
  await expect(page.getByText("Add at least one photo")).toBeVisible();
  await page.getByLabel("Add photos").setInputFiles({ name: "car.png", mimeType: "image/png", buffer: PHOTO });
  await expect(page.getByRole("list", { name: "Photos" }).getByRole("img")).toHaveCount(1);
  await page.getByRole("button", { name: "Next: Vehicle details" }).click();

  await page.getByLabel("Listing title", { exact: true }).fill("2014 Kia Picanto, low mileage");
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
  await page.getByLabel("Buy Now Price (optional)", { exact: true }).fill("15000");
  await page.getByRole("button", { name: "Next: Review and publish" }).click();
  await expect(page.getByText("Set the Buy Now Price above the Starting Bid")).toBeVisible();
  await page.getByLabel("Buy Now Price (optional)", { exact: true }).fill("");
  await page.getByRole("button", { name: "Next: Review and publish" }).click();

  await page.getByRole("button", { name: "Publish Auction" }).click();
  const error = page.getByRole("alert").filter({ hasText: "See Plans" });
  await expect(error).toContainText("Free");
  await expect(error.getByRole("link", { name: "See Plans" })).toHaveAttribute("href", "/billing");
  await expect(page).toHaveURL("/sell");
});
