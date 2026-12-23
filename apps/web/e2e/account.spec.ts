import { expect, test, type Page } from "@playwright/test";
import { createVerifiedUser, lastVerificationLink, PASSWORD, uniqueEmail } from "./support/accounts";

async function logIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("banner").getByRole("link", { name: "Ama" })).toBeVisible();
}

test("a Verified User edits their profile", async ({ page, request }) => {
  const { email } = await createVerifiedUser(request);
  await logIn(page, email);
  await expect(page.getByRole("complementary", { name: "Email verification" })).toHaveCount(0);

  await page.goto("/account");
  const profile = page.getByRole("region", { name: "Profile" });
  await expect(profile.getByText(email)).toBeVisible();
  await expect(profile.getByText("Verified", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Sign-in methods" }).getByText("In use")).toHaveCount(1);
  await expect(page.getByRole("region", { name: "Verify your email address" })).toHaveCount(0);

  await profile.getByLabel("Phone (optional)").fill("12345");
  await profile.getByLabel("First name").fill("Akosua");
  await profile.getByRole("button", { name: "Save changes" }).click();
  await expect(profile.getByText("Enter a Ghana phone number, e.g. 024 123 4567")).toBeVisible();

  await profile.getByLabel("Phone (optional)").fill("+233 24 123 4567");
  await profile.getByRole("button", { name: "Save changes" }).click();
  await expect(profile.getByRole("status")).toHaveText("Your profile has been saved.");
  await expect(page.getByRole("banner").getByRole("link", { name: "Akosua" })).toBeVisible();

  await page.reload();
  await expect(profile.getByLabel("First name")).toHaveValue("Akosua");
  await expect(profile.getByLabel("Phone (optional)")).toHaveValue("024 123 4567");
});

test("an unverified user is prompted to verify across the site until they do", async ({ page, request }) => {
  const email = uniqueEmail("kofi");
  await request.post("/api/v1/auth/register", { data: { firstName: "Ama", lastName: "Owusu", email, password: PASSWORD } });
  const firstLink = await lastVerificationLink(request, email);
  await logIn(page, email);

  const siteBanner = page.getByRole("complementary", { name: "Email verification" });
  await expect(siteBanner).toContainText("Verify your email address");
  await siteBanner.getByRole("button", { name: "Resend link" }).click();
  await expect(siteBanner).toContainText("We've sent a new link. Check your inbox.");
  const newLink = await lastVerificationLink(request, email);
  expect(newLink).not.toBe(firstLink);

  await siteBanner.getByRole("link", { name: "Your account" }).click();
  await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
  await expect(siteBanner).toHaveCount(0);
  const accountBanner = page.getByRole("region", { name: "Verify your email address" });
  await expect(accountBanner).toContainText(email);
  await expect(page.getByRole("region", { name: "Profile" }).getByText("Not verified")).toBeVisible();
  await accountBanner.getByRole("button", { name: "Send a new link" }).click();
  await expect(accountBanner.getByRole("status")).toBeVisible();

  // Verify in another tab: the banner is gone on the next page.
  const otherTab = await page.context().newPage();
  await otherTab.goto(await lastVerificationLink(request, email));
  await expect(otherTab.getByRole("heading", { name: "Email verified" })).toBeVisible();
  await otherTab.close();
  await page.goto("/");
  await expect(page.getByRole("banner").getByRole("link", { name: "Ama" })).toBeVisible();
  await expect(siteBanner).toHaveCount(0);
});
