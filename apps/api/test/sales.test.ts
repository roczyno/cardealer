import { describe, expect, it } from "vitest";
import { AuctionJob } from "../src/modules/auctions/auction-jobs.ts";
import { createAuction, reachEndTime } from "./support/auctions.ts";
import { buyNow, placeBid } from "./support/bids.ts";
import { logInAs, signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

type TestApp = ReturnType<typeof createTestApp>;
type Party = Awaited<ReturnType<typeof signIn>>;

/** An Auction won by a Bid of `amount`, closed at its end time by the close job. Sessions are fresh. */
async function auctionWonAtEndTime(app: TestApp, amount = 5_100_000) {
  const { auction, seller } = await createAuction(app, { input: { startingBid: 5_000_000 } });
  const [kofi, winner] = [await signIn(app, { firstName: "Kofi" }), await signIn(app, { firstName: "Esi", lastName: "Owusu" })];
  await placeBid(app, auction, kofi, 5_000_000).expect(201);
  await placeBid(app, auction, winner, amount).expect(201);
  reachEndTime(app, auction);
  await app.jobs.runDue();
  return {
    auction,
    seller: await logInAs(app, seller.user),
    winner: await logInAs(app, winner.user),
    outbid: await logInAs(app, kofi.user),
  };
}

const mySales = async (app: TestApp, party: Party) =>
  (await app.http.get("/api/v1/sales").set(party.auth).expect(200)).body.items as Array<Record<string, unknown>>;

describe("Sale creation", () => {
  it("creates a Sale at the winning amount when an Auction closes with a Winner", async () => {
    const app = createTestApp();
    const { auction, seller, winner, outbid } = await auctionWonAtEndTime(app, 5_100_000);

    const [sale] = await mySales(app, winner);
    expect(sale).toMatchObject({
      auction: { id: auction.id, title: "2018 Toyota Corolla LE, one owner" },
      amount: 5_100_000,
      status: "PENDING",
      role: "WINNER",
      seller: { id: seller.user.id, confirmedAt: null },
      winner: { id: winner.user.id, displayName: "Esi O.", confirmedAt: null },
      fellThrough: null,
      createdAt: app.clock.now().toISOString(),
      resolvedAt: null,
    });
    expect(await mySales(app, seller)).toEqual([{ ...sale, role: "SELLER" }]);
    expect(await mySales(app, outbid)).toEqual([]);
  });

  it("announces the new Sale once on the Sale hook", async () => {
    const app = createTestApp();
    const { auction, seller, winner } = await auctionWonAtEndTime(app, 5_100_000);

    expect(app.saleEvents).toEqual([
      {
        type: "SALE_CREATED",
        sale: {
          id: expect.any(String),
          auctionId: auction.id,
          sellerId: seller.user.id,
          winnerId: winner.user.id,
          amount: 5_100_000,
          status: "PENDING",
        },
      },
    ]);
  });

  it("creates a Sale at the Buy Now Price when the Winner used Buy Now", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app, { input: { startingBid: 5_000_000, buyNowPrice: 9_000_000 } });
    const [kofi, esi] = [await signIn(app), await signIn(app)];
    await placeBid(app, auction, kofi, 5_000_000).expect(201);
    await buyNow(app, auction, esi).expect(200);
    await app.jobs.runDue();

    const [sale] = await mySales(app, esi);
    expect(sale).toMatchObject({ amount: 9_000_000, status: "PENDING", role: "WINNER", seller: { id: seller.user.id } });
    expect(await mySales(app, seller)).toHaveLength(1);
  });

  it("creates no Sale for an Auction that went Unsold or was closed by its Seller", async () => {
    const app = createTestApp();
    const { auction: unsold, seller } = await createAuction(app);
    const { auction: withdrawn, seller: other } = await createAuction(app);
    await app.http.post(`/api/v1/auctions/${withdrawn.id}/close`).set(other.auth).expect(200);
    reachEndTime(app, unsold);
    await app.jobs.runDue();

    expect(await mySales(app, await logInAs(app, seller.user))).toEqual([]);
    expect(await mySales(app, await logInAs(app, other.user))).toEqual([]);
    expect(app.saleEvents).toEqual([]);
  });

  it("creates only one Sale when the after-close job runs again (a retry or a duplicate)", async () => {
    const app = createTestApp();
    const { auction, winner } = await auctionWonAtEndTime(app);

    await app.jobs.run(AuctionJob.closed, { auctionId: auction.id });
    await Promise.all([
      app.jobs.run(AuctionJob.closed, { auctionId: auction.id }),
      app.jobs.run(AuctionJob.closed, { auctionId: auction.id }),
    ]);

    expect(await mySales(app, winner)).toHaveLength(1);
    expect(app.saleEvents.map((event) => event.type)).toEqual(["SALE_CREATED"]);
  });

  it("is opened by the Sales sweep when the after-close job was lost", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app, { input: { startingBid: 5_000_000 } });
    const esi = await signIn(app);
    await placeBid(app, auction, esi, 5_000_000).expect(201);
    reachEndTime(app, auction);
    await app.jobs.run(AuctionJob.close, { auctionId: auction.id });
    app.jobs.discard((job) => job.name === AuctionJob.closed);

    await app.jobs.runScheduled();

    const winner = await logInAs(app, esi.user);
    expect(await mySales(app, winner)).toEqual([expect.objectContaining({ amount: 5_000_000, role: "WINNER" })]);
    expect(await mySales(app, await logInAs(app, seller.user))).toHaveLength(1);
    expect(app.logs.lines).toContainEqual(expect.objectContaining({ msg: "Sales sweep opened missing Sales", opened: 1 }));

    await app.jobs.runScheduled();
    expect(app.saleEvents.map((event) => event.type)).toEqual(["SALE_CREATED"]);
  });
});
