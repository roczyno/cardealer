import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

// Captures the README's media against the demo seed (see playwright.media.config.ts). Not part of `pnpm e2e`.

const MEDIA = fileURLToPath(new URL("../../../docs/media/", import.meta.url));
const DEMO_PHOTOS = fileURLToPath(new URL("../../api/demo/photos/", import.meta.url));
const PASSWORD = "sample-password";

async function logIn(page: Page, email: string, firstName: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("banner").getByRole("link", { name: firstName })).toBeVisible();
}

async function token(request: APIRequestContext, email: string) {
  const login = await request.post("/api/v1/auth/login", { data: { email, password: PASSWORD } });
  expect(login.ok()).toBe(true);
  return ((await login.json()) as { accessToken: string }).accessToken;
}

test.beforeAll(() => mkdirSync(MEDIA, { recursive: true }));

test("listing assistant screenshot", async ({ page, request }) => {
  // Tall enough that nothing scrolls (the sticky header would otherwise land in the middle of the shot).
  await page.setViewportSize({ width: 1280, height: 2200 });
  await logIn(page, "seller@example.com", "Kojo");
  await page.goto("/sell");
  await page.getByLabel("Add photos").setInputFiles([`${DEMO_PHOTOS}rav4-2017-1.jpg`, `${DEMO_PHOTOS}rav4-2017-2.jpg`]);
  await expect(page.getByRole("list", { name: "Photos" }).getByRole("img")).toHaveCount(2);

  // What the (faked) model sees in the photos.
  const scripted = await request.post("/api/v1/__test__/ai/script", {
    data: {
      feature: "LISTING_ASSISTANT",
      reply: {
        vehicleVisible: true,
        make: { value: "Toyota", confidence: "HIGH", uncertainty: null },
        model: { value: "RAV4", confidence: "HIGH", uncertainty: null },
        year: { from: 2016, to: 2018, confidence: "MEDIUM", uncertainty: "The lights and grille match the 2016 to 2018 RAV4." },
        bodyType: { value: "SUV", confidence: "HIGH", uncertainty: null },
        colour: { value: "White", confidence: "HIGH", uncertainty: null },
        conditionNotes: { value: null, confidence: "LOW", uncertainty: "Only the outside is shown, so the condition can't be judged." },
        description: {
          value: "White Toyota RAV4 SUV with straight panels, even paint and alloy wheels in good shape. The interior isn't shown.",
          confidence: "MEDIUM",
          uncertainty: null,
        },
      },
    },
  });
  expect(scripted.status()).toBe(204);
  const assistant = page.getByRole("region", { name: "Listing assistant" });
  await assistant.getByRole("button", { name: "Suggest details" }).click();
  const suggestions = assistant.getByRole("list", { name: "Suggestions" });
  await expect(suggestions.getByRole("listitem", { name: "Make", exact: true })).toContainText("Toyota");
  await suggestions.getByRole("listitem", { name: "Make", exact: true }).getByRole("button", { name: /^Accept/ }).click();
  await suggestions.getByRole("listitem", { name: "Model", exact: true }).getByRole("button", { name: /^Accept/ }).click();
  await page.mouse.move(0, 0);
  const main = await page.locator("main").boundingBox();
  if (!main) throw new Error("No main content");
  await page.screenshot({ path: `${MEDIA}listing-assistant.png`, clip: { x: main.x + 240, y: main.y, width: main.width - 480, height: main.height } });
});

test("live bidding GIF", async ({ browser, request }) => {
  // The demo Corolla that ends soonest: bring it to its final minute so Bids extend it.
  const listed = await request.get("/api/v1/auctions", { params: { q: "Corolla", status: "ACTIVE", sort: "ENDING_SOONEST" } });
  const auction = ((await listed.json()) as { items: Array<{ id: string }> }).items[0];
  if (!auction) throw new Error("Seed the demo marketplace first");
  await request.post(`/api/v1/__test__/auctions/${auction.id}/end-in`, { data: { seconds: 75 } });
  const rivals = [await token(request, "bidder@example.com"), await token(request, "nana.adjei@example.com")];

  const size = { width: 1180, height: 700 };
  const videoDir = fileURLToPath(new URL("../test-results/media-video/", import.meta.url));
  rmSync(videoDir, { recursive: true, force: true });
  const context = await browser.newContext({ viewport: size, recordVideo: { dir: videoDir, size } });
  const page = await context.newPage();
  await logIn(page, "selorm.agbeko@example.com", "Selorm");
  await page.goto(`/auctions/${auction.id}`);
  const panel = page.getByRole("region", { name: "Bid panel" });
  await expect(page.getByRole("status", { name: "Live updates" })).toHaveText("Live");
  const started = Date.now();
  await page.waitForTimeout(1200);

  // Rivals bid from elsewhere; the page updates live (Current Bid, history, the Extended end time).
  const bid = async (accessToken: string) => {
    const current = await request.get(`/api/v1/auctions/${auction.id}`);
    const { minimumBid } = (await current.json()) as { minimumBid: number };
    const placed = await request.post(`/api/v1/auctions/${auction.id}/bids`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      data: { amount: minimumBid + 40_000 },
    });
    expect(placed.status(), await placed.text()).toBe(201);
  };
  for (const accessToken of [rivals[1], rivals[0], rivals[1]]) {
    if (accessToken) await bid(accessToken);
    await page.waitForTimeout(1600);
  }
  // Then the viewer bids in the page.
  await panel.getByRole("button", { name: "Place Bid" }).click();
  await expect(panel).toContainText("You hold the highest Bid.");
  await page.waitForTimeout(1600);
  if (rivals[0]) await bid(rivals[0]);
  await page.waitForTimeout(2200);
  const clip = (Date.now() - started) / 1000;
  await context.close();

  const video = await page.video()?.path();
  if (!video) throw new Error("No video recorded");
  const gif = `${MEDIA}live-bidding.gif`;
  const ffmpeg = process.env.FFMPEG ?? "ffmpeg";
  // Leaves out the site header (the first 64 px).
  const filters = "crop=iw:ih-64:0:64,fps=8,scale=880:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle";
  const converted = spawnSync(ffmpeg, ["-y", "-ss", String(Math.max(0, (await videoLength(ffmpeg, video)) - clip)), "-i", video, "-vf", filters, "-loop", "0", gif], {
    encoding: "utf8",
  });
  expect(converted.status, converted.stderr).toBe(0);
  expect(statSync(gif).size).toBeLessThan(3 * 1024 * 1024);
});

/** The video's length in seconds (the GIF starts once the page is ready, not at the log in). */
async function videoLength(ffmpeg: string, path: string): Promise<number> {
  const probe = spawnSync(ffmpeg, ["-i", path, "-f", "null", "-"], { encoding: "utf8" });
  const times = [...probe.stderr.matchAll(/time=(\d+):(\d+):(\d+\.\d+)/g)];
  const last = times.at(-1);
  if (!last) throw new Error(`Could not read the video's length: ${probe.stderr.slice(-500)}`);
  return Number(last[1]) * 3600 + Number(last[2]) * 60 + Number(last[3]);
}
