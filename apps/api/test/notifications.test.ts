import { describe, expect, it } from "vitest";
import { createAuction } from "./support/auctions.ts";
import { placeBid } from "./support/bids.ts";
import { signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

type TestApp = ReturnType<typeof createTestApp>;
type Party = Awaited<ReturnType<typeof signIn>>;

const notificationsOf = async (app: TestApp, user: Party) =>
  (await app.http.get("/api/v1/notifications").set(user.auth).expect(200)).body as {
    items: Array<Record<string, unknown>>;
    unreadCount: number;
    hasMore: boolean;
  };

describe("outbid", () => {
  it("tells the Bidder who held the Current Bid that they were outbid", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app, { input: { startingBid: 5_000_000 } });
    const kofi = await signIn(app, { firstName: "Kofi" });
    const esi = await signIn(app, { firstName: "Esi" });
    await placeBid(app, auction, kofi, 5_000_000).expect(201);

    await placeBid(app, auction, esi, 5_100_000).expect(201);

    expect(await notificationsOf(app, kofi)).toEqual({
      items: [
        {
          id: expect.any(String),
          type: "OUTBID",
          title: "You were outbid on 2018 Toyota Corolla LE, one owner",
          body: "The Current Bid is now GH₵51,000.00.",
          link: `/auctions/${auction.id}`,
          count: 1,
          readAt: null,
          createdAt: app.clock.now().toISOString(),
          updatedAt: app.clock.now().toISOString(),
        },
      ],
      unreadCount: 1,
      hasMore: false,
    });
    expect((await notificationsOf(app, esi)).items).toEqual([]);
    expect((await notificationsOf(app, seller)).items).toEqual([]);
  });
});
