import { describe, expect, it } from "vitest";
import { createAuction } from "./support/auctions.ts";
import { logInAs, signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

type TestApp = ReturnType<typeof createTestApp>;
type Party = Awaited<ReturnType<typeof signIn>>;

const DAY = 24 * 60 * 60 * 1000;

/** Opens the Auction page as a visitor (identified by browser) or as a signed-in user. */
function view(app: TestApp, auction: { id: string }, viewer: { userAgent: string } | Party) {
  const request = app.http.get(`/api/v1/auctions/${auction.id}`);
  if ("auth" in viewer) request.set(viewer.auth);
  else request.set("User-Agent", viewer.userAgent);
  return request.expect(200);
}

const sellerDashboard = async (app: TestApp, seller: Party) =>
  (await app.http.get("/api/v1/me/dashboard/seller").set(seller.auth).expect(200)).body;

describe("Auction views", () => {
  it("counts each viewer once per day, visitors included, and not the Seller", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app);
    const kofi = await signIn(app);
    const firefox = { userAgent: "Firefox" };
    const safari = { userAgent: "Safari" };

    await view(app, auction, firefox);
    await view(app, auction, firefox);
    await view(app, auction, safari);
    await view(app, auction, kofi);
    await view(app, auction, kofi);
    await view(app, auction, seller);

    const [today] = (await sellerDashboard(app, seller)).auctions;
    expect(today).toMatchObject({ views: 3, daily: [{ day: "2026-01-01", views: 3, bids: 0 }] });

    app.clock.advanceBy(DAY);
    await view(app, auction, firefox);
    await view(app, auction, await logInAs(app, kofi.user));

    const [tomorrow] = (await sellerDashboard(app, await logInAs(app, seller.user))).auctions;
    expect(tomorrow).toMatchObject({
      views: 5,
      daily: [
        { day: "2026-01-01", views: 3, bids: 0 },
        { day: "2026-01-02", views: 2, bids: 0 },
      ],
    });
  });

  it("keeps no IP address, browser or user id with a view", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app);
    const kofi = await signIn(app);
    await view(app, auction, { userAgent: "Firefox" });
    await view(app, auction, kofi);

    const stored = JSON.stringify(await app.deps.db.auctionView.findMany());
    expect(stored).not.toContain("127.0.0.1");
    expect(stored).not.toContain("Firefox");
    expect(stored).not.toContain(kofi.user.id);
  });
});
