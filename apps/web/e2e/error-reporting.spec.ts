import { expect, test, type Page } from "@playwright/test";

// Sentry sits behind the web app's ErrorReporter port; this journey installs a recording reporter in
// its place (window.__cardealerErrorReporter) and reads back what would have been sent.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const reports: Array<{ message: string; requestId: string | null }> = [];
    Object.assign(window, {
      __errorReports: reports,
      __cardealerErrorReporter: {
        capture: (error: unknown, context: { requestId: string | null }) =>
          reports.push({ message: error instanceof Error ? error.message : String(error), requestId: context.requestId }),
      },
    });
  });
});

const reports = (page: Page) =>
  page.evaluate(() => (window as unknown as { __errorReports: Array<{ message: string; requestId: string | null }> }).__errorReports);

test("an API failure is reported with the request id of the failed response", async ({ page }) => {
  await page.route("**/api/v1/health/ready", (route) =>
    route.fulfill({
      status: 500,
      contentType: "application/json",
      headers: { "X-Request-Id": "e2e-request-0042" },
      body: JSON.stringify({ message: "Something went wrong", code: "INTERNAL_ERROR" }),
    }),
  );

  await page.goto("/");

  await expect.poll(() => reports(page)).toEqual([{ message: "Something went wrong", requestId: "e2e-request-0042" }]);
});

test("expected API answers (4xx) are not reported", async ({ page }) => {
  await page.goto("/auctions/0196e5a0-0000-7000-8000-000000000000");

  // The Auction query retries before giving up.
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible({ timeout: 15_000 });
  expect(await reports(page)).toEqual([]);
});
