import { expect, test } from "@playwright/test";
import { createVerifiedUser, logIn } from "./support/accounts";

const PHOTO = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

const DESCRIPTION = "Silver Toyota Corolla saloon. The photo shows straight panels and even paint; the interior isn't shown.";

/** What the (fake) model sees in the photo: sure of the make, unsure of the colour, can't judge the condition. */
const REPLY = {
  vehicleVisible: true,
  make: { value: "Toyota", confidence: "HIGH", uncertainty: null },
  model: { value: "Corolla", confidence: "HIGH", uncertainty: null },
  year: { from: 2014, to: 2016, confidence: "MEDIUM", uncertainty: "The lights match the 2014 to 2016 Corolla." },
  bodyType: { value: "SEDAN", confidence: "HIGH", uncertainty: null },
  colour: { value: "Silver", confidence: "LOW", uncertainty: "The photo is dark." },
  conditionNotes: { value: null, confidence: "LOW", uncertainty: "The photo is too dark to judge the condition." },
  description: { value: DESCRIPTION, confidence: "MEDIUM", uncertainty: null },
};

test("a Seller gets Suggestions from their photos and accepts them field by field, keeping what they typed", async ({ page, request }) => {
  const seller = await createVerifiedUser(request, "seller");
  await logIn(page, seller);
  await page.goto("/sell");
  await expect(page.getByRole("heading", { name: "Step 1 of 4: Photos" })).toBeVisible();
  const assistant = page.getByRole("region", { name: "Listing assistant" });
  // Nothing to look at yet.
  await expect(assistant).toHaveCount(0);

  await page.getByLabel("Add photos").setInputFiles({ name: "car.png", mimeType: "image/png", buffer: PHOTO });
  await expect(page.getByRole("list", { name: "Photos" }).getByRole("img")).toHaveCount(1);

  // The Seller already knows the model, and types it in first.
  await page.getByRole("button", { name: "Next: Vehicle details" }).click();
  await page.getByRole("textbox", { name: "Model", exact: true }).fill("Corolla Altis");
  await page.getByRole("button", { name: "Back" }).click();

  const field = (name: string) => page.getByRole("textbox", { name, exact: true });
  const scripted = await request.post("/api/v1/__test__/ai/script", { data: { reply: REPLY, feature: "LISTING_ASSISTANT" } });
  expect(scripted.status()).toBe(204);
  await assistant.getByRole("button", { name: "Suggest details" }).click();

  const suggestions = assistant.getByRole("list", { name: "Suggestions" });
  const row = (name: string) => suggestions.getByRole("listitem", { name, exact: true });
  await expect(row("Make")).toContainText("Toyota");
  await expect(row("Make")).toContainText("High confidence");
  await row("Make").getByRole("button", { name: "Accept the make suggestion" }).click();
  await expect(row("Make")).toContainText("Added to your listing");

  // What the Seller typed stays: that Suggestion can't be accepted.
  await expect(row("Model")).toContainText("You've already filled this in");
  await expect(row("Model").getByRole("button", { name: /Accept/ })).toHaveCount(0);

  // A likely range: the Seller picks the year.
  await expect(row("Year")).toContainText("2014–2016");
  await expect(row("Year")).toContainText("Medium confidence");
  await row("Year").getByRole("group", { name: "Choose the year" }).getByRole("button", { name: "Use 2015" }).click();
  await expect(row("Year")).toContainText("Added to your listing");
  await expect(row("Year")).not.toContainText("2014–2016");

  // Unsure results say so; the Seller dismisses the colour.
  await expect(row("Exterior colour")).toContainText("Low confidence");
  await expect(row("Exterior colour")).toContainText("The photo is dark.");
  await row("Exterior colour").getByRole("button", { name: "Dismiss the exterior colour suggestion" }).click();
  await expect(row("Exterior colour")).toHaveCount(0);
  await expect(row("Condition notes")).toContainText("The photo is too dark to judge the condition.");
  await expect(row("Condition notes").getByRole("button", { name: /Accept/ })).toHaveCount(0);

  await row("Description").getByRole("button", { name: "Accept the description suggestion" }).click();

  // Only the accepted Suggestions reached the form.
  await page.getByRole("button", { name: "Next: Vehicle details" }).click();
  await expect(field("Make")).toHaveValue("Toyota");
  await expect(field("Model")).toHaveValue("Corolla Altis");
  await expect(field("Year")).toHaveValue("2015");
  await expect(field("Exterior colour")).toHaveValue("");
  await expect(page.getByRole("combobox", { name: "Body type", exact: true })).toHaveValue("");
  await expect(field("Condition notes (optional)")).toHaveValue("");
  await expect(field("Description")).toHaveValue(DESCRIPTION);

  // Accepted values are part of the saved draft.
  await page.reload();
  await expect(field("Make")).toHaveValue("Toyota");
  await expect(field("Year")).toHaveValue("2015");
});
