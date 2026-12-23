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

/** A Sale (PENDING) between a fresh Seller and Winner, plus an outsider. */
async function givenSale(app: TestApp) {
  const won = await auctionWonAtEndTime(app);
  const [sale] = await mySales(app, won.winner);
  return { ...won, sale: sale as { id: string } };
}

const confirm = (app: TestApp, sale: { id: string }, party: Party) =>
  app.http.post(`/api/v1/sales/${sale.id}/confirm`).set(party.auth);
const fellThrough = (app: TestApp, sale: { id: string }, party: Party, reason: unknown) =>
  app.http.post(`/api/v1/sales/${sale.id}/fell-through`).set(party.auth).send({ reason });

describe("Sale outcome", () => {
  it("stays Pending after one party confirms and is Completed once both have", async () => {
    const app = createTestApp();
    const { sale, seller, winner } = await givenSale(app);

    app.clock.advanceBy(60 * 1000);
    const first = await confirm(app, sale, winner).expect(200);
    expect(first.body).toMatchObject({
      status: "PENDING",
      winner: { confirmedAt: app.clock.now().toISOString() },
      seller: { confirmedAt: null },
      resolvedAt: null,
    });

    app.clock.advanceBy(60 * 1000);
    const second = await confirm(app, sale, await logInAs(app, seller.user)).expect(200);
    expect(second.body).toMatchObject({
      status: "COMPLETED",
      role: "SELLER",
      seller: { confirmedAt: app.clock.now().toISOString() },
      winner: { confirmedAt: first.body.winner.confirmedAt },
      resolvedAt: app.clock.now().toISOString(),
    });
    expect(app.saleEvents.map((event) => [event.type, "by" in event ? event.by : null])).toEqual([
      ["SALE_CREATED", null],
      ["SALE_CONFIRMED", "WINNER"],
      ["SALE_COMPLETED", "SELLER"],
    ]);
    expect(app.saleEvents.at(-1)).toMatchObject({ sale: { id: sale.id, status: "COMPLETED" } });
  });

  it("changes nothing when a party confirms twice", async () => {
    const app = createTestApp();
    const { sale, winner } = await givenSale(app);
    const first = await confirm(app, sale, winner).expect(200);

    app.clock.advanceBy(60 * 1000);
    const again = await confirm(app, sale, winner).expect(200);

    expect(again.body).toEqual(first.body);
    expect(app.saleEvents.map((event) => event.type)).toEqual(["SALE_CREATED", "SALE_CONFIRMED"]);
  });

  it("completes exactly once when both parties confirm at the same moment", async () => {
    const app = createTestApp();
    const { sale, seller, winner } = await givenSale(app);

    await Promise.all([confirm(app, sale, seller).expect(200), confirm(app, sale, winner).expect(200)]);

    expect((await app.http.get(`/api/v1/sales/${sale.id}`).set(winner.auth).expect(200)).body.status).toBe("COMPLETED");
    expect(app.saleEvents.filter((event) => event.type === "SALE_COMPLETED")).toHaveLength(1);
  });

  it("can be marked Fell Through by either party, with a reason, even after they confirmed", async () => {
    const app = createTestApp();
    const { sale, seller, winner } = await givenSale(app);
    await confirm(app, sale, seller).expect(200);

    app.clock.advanceBy(60 * 1000);
    const response = await fellThrough(app, sale, seller, "  The buyer never came to collect the car.  ").expect(200);

    expect(response.body).toMatchObject({
      status: "FELL_THROUGH",
      fellThrough: { by: "SELLER", reason: "The buyer never came to collect the car." },
      resolvedAt: app.clock.now().toISOString(),
    });
    expect((await app.http.get(`/api/v1/sales/${sale.id}`).set(winner.auth).expect(200)).body).toMatchObject({
      status: "FELL_THROUGH",
      role: "WINNER",
      fellThrough: { by: "SELLER" },
    });
    expect(app.saleEvents.at(-1)).toEqual({
      type: "SALE_FELL_THROUGH",
      sale: expect.objectContaining({ id: sale.id, status: "FELL_THROUGH" }),
      by: "SELLER",
      reason: "The buyer never came to collect the car.",
    });
  });

  it("lets the Winner mark it Fell Through too", async () => {
    const app = createTestApp();
    const { sale, winner } = await givenSale(app);

    const response = await fellThrough(app, sale, winner, "The car was not as described.").expect(200);

    expect(response.body).toMatchObject({ status: "FELL_THROUGH", fellThrough: { by: "WINNER" } });
  });

  it("requires a reason to mark it Fell Through", async () => {
    const app = createTestApp();
    const { sale, winner } = await givenSale(app);

    for (const reason of [undefined, "", "   ", "x".repeat(501)]) {
      const response = await fellThrough(app, sale, winner, reason).expect(400);
      expect(response.body.code).toBe("VALIDATION_FAILED");
    }
    expect((await app.http.get(`/api/v1/sales/${sale.id}`).set(winner.auth)).body.status).toBe("PENDING");
  });

  it("is final once Completed or Fell Through", async () => {
    const app = createTestApp();
    const first = await givenSale(app);
    const completed = first.sale;
    await confirm(app, completed, first.seller).expect(200);
    await confirm(app, completed, first.winner).expect(200);
    // The second Auction runs for a day: log the first Winner in again.
    const { sale: failed, winner: other } = await givenSale(app);
    const winner = await logInAs(app, first.winner.user);
    await fellThrough(app, failed, other, "Changed my mind.").expect(200);

    for (const response of [
      await fellThrough(app, completed, winner, "Too late."),
      await confirm(app, completed, winner),
      await confirm(app, failed, other),
      await fellThrough(app, failed, other, "Again."),
    ]) {
      expect(response.status).toBe(409);
      expect(response.body.code).toBe("SALE_RESOLVED");
    }
    expect((await app.http.get(`/api/v1/sales/${completed.id}`).set(winner.auth)).body.status).toBe("COMPLETED");
    expect((await app.http.get(`/api/v1/sales/${failed.id}`).set(other.auth)).body).toMatchObject({
      status: "FELL_THROUGH",
      fellThrough: { reason: "Changed my mind." },
    });
  });

  it("is invisible to everyone but its two parties", async () => {
    const app = createTestApp();
    const { sale, outbid } = await givenSale(app);
    const stranger = await signIn(app);

    for (const party of [outbid, stranger]) {
      for (const response of [
        await app.http.get(`/api/v1/sales/${sale.id}`).set(party.auth),
        await confirm(app, sale, party),
        await fellThrough(app, sale, party, "Not mine."),
      ]) {
        expect(response.status).toBe(404);
        expect(response.body.code).toBe("SALE_NOT_FOUND");
      }
    }
    expect((await app.http.get("/api/v1/sales/not-a-uuid").set(stranger.auth)).status).toBe(404);
    expect((await app.http.get(`/api/v1/sales/${sale.id}`)).status).toBe(401);
  });
});

describe("phone numbers", () => {
  const setPhone = (app: TestApp, party: Party, phone: string) =>
    app.http.patch("/api/v1/me").set(party.auth).send({ phone }).expect(200);

  it("are revealed to the counterpart of a Sale, and only there", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app, { input: { startingBid: 5_000_000 } });
    const esi = await signIn(app);
    await setPhone(app, seller, "024 123 4567");
    await setPhone(app, esi, "0201234567");
    await placeBid(app, auction, esi, 5_000_000).expect(201);

    // Before the Sale exists, nothing shows either number.
    const beforeClose = [
      await app.http.get(`/api/v1/auctions/${auction.id}`),
      await app.http.get(`/api/v1/auctions/${auction.id}/bids`),
      await app.http.get("/api/v1/sales").set(esi.auth),
    ];
    for (const response of beforeClose) expect(JSON.stringify(response.body)).not.toMatch(/\+233/);

    reachEndTime(app, auction);
    await app.jobs.runDue();
    const [winner, sellerAgain, stranger] = [await logInAs(app, esi.user), await logInAs(app, seller.user), await signIn(app)];

    const [asWinner] = await mySales(app, winner);
    expect(asWinner).toMatchObject({ seller: { phone: "+233241234567", name: "Ama Mensah" }, winner: { phone: "+233201234567" } });
    const asSeller = (await app.http.get(`/api/v1/sales/${asWinner?.id as string}`).set(sellerAgain.auth).expect(200)).body;
    expect(asSeller).toMatchObject({ winner: { phone: "+233201234567" } });

    const elsewhere = [
      await app.http.get(`/api/v1/auctions/${auction.id}`),
      await app.http.get(`/api/v1/auctions/${auction.id}/bids`),
      await app.http.get(`/api/v1/sales/${asWinner?.id as string}`).set(stranger.auth),
      await app.http.get("/api/v1/sales").set(stranger.auth),
    ];
    for (const response of elsewhere) expect(JSON.stringify(response.body)).not.toMatch(/\+233/);
  });

  it("are null when a party has not given one", async () => {
    const app = createTestApp();
    const { sale, winner } = await givenSale(app);

    const view = (await app.http.get(`/api/v1/sales/${sale.id}`).set(winner.auth).expect(200)).body;
    expect(view.seller.phone).toBeNull();
    expect(view.winner.phone).toBeNull();
  });
});

describe("reminders", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const remindersTo = (app: TestApp, party: Party) =>
    app.outbox.sent.filter((email) => email.to === party.user.email && /still open/.test(email.subject));
  const at = (sale: { createdAt: string }, days: number) => new Date(new Date(sale.createdAt).getTime() + days * DAY);

  async function givenOpenSale(app: TestApp) {
    const given = await givenSale(app);
    const [sale] = await mySales(app, given.winner);
    return { ...given, sale: sale as { id: string; createdAt: string } };
  }

  it("go to both parties when the Sale is still unresolved after 7 and after 14 days", async () => {
    const app = createTestApp();
    const { sale, seller, winner } = await givenOpenSale(app);

    app.clock.set(new Date(at(sale, 7).getTime() - 1));
    await app.jobs.runDue();
    expect(remindersTo(app, seller)).toEqual([]);

    app.clock.set(at(sale, 7));
    await app.jobs.runDue();
    expect(remindersTo(app, seller)).toHaveLength(1);
    expect(remindersTo(app, winner)).toHaveLength(1);
    expect(remindersTo(app, winner)[0]?.text).toContain(`/sales/${sale.id}`);
    expect(app.saleEvents.at(-1)).toMatchObject({ type: "SALE_REMINDER", daysUnresolved: 7, sale: { id: sale.id } });

    app.clock.set(at(sale, 14));
    await app.jobs.runDue();
    expect(remindersTo(app, seller)).toHaveLength(2);
    expect(remindersTo(app, winner)).toHaveLength(2);
    expect(app.saleEvents.at(-1)).toMatchObject({ type: "SALE_REMINDER", daysUnresolved: 14 });

    app.clock.set(at(sale, 30));
    await app.jobs.runDue();
    await app.jobs.runScheduled();
    expect(remindersTo(app, seller)).toHaveLength(2);
  });

  it("stop once the Sale is resolved", async () => {
    const app = createTestApp();
    const { sale, seller, winner } = await givenOpenSale(app);
    await confirm(app, sale, seller).expect(200);
    await confirm(app, sale, winner).expect(200);
    const { sale: failed, seller: other } = await givenOpenSale(app);
    await fellThrough(app, failed, other, "Sold elsewhere.").expect(200);

    app.clock.set(at(failed, 15));
    await app.jobs.runDue();
    await app.jobs.runScheduled();

    expect(app.outbox.sent.filter((email) => /still open/.test(email.subject))).toEqual([]);
    expect(app.saleEvents.filter((event) => event.type === "SALE_REMINDER")).toEqual([]);
  });

  it("are sent once even when a reminder job runs twice", async () => {
    const app = createTestApp();
    const { sale, seller } = await givenOpenSale(app);
    const reminder = app.jobs.pending.find((job) => job.name === "sale-reminder");
    expect(reminder).toBeDefined();

    app.clock.set(at(sale, 7));
    await Promise.all([app.jobs.run("sale-reminder", reminder?.data), app.jobs.run("sale-reminder", reminder?.data)]);
    await app.jobs.runDue();

    expect(remindersTo(app, seller)).toHaveLength(1);
  });

  it("are sent by the Sales sweep when their jobs were lost", async () => {
    const app = createTestApp();
    const first = await givenOpenSale(app);
    const second = await givenOpenSale(app);
    app.jobs.discard(() => true);

    app.clock.set(at(second.sale, 7));
    await app.jobs.runScheduled();
    await app.jobs.runDue(); // the email copies (Notifications)
    expect(remindersTo(app, first.seller)).toHaveLength(1);
    expect(remindersTo(app, second.winner)).toHaveLength(1);

    app.clock.set(at(first.sale, 20));
    await app.jobs.runScheduled();
    await app.jobs.runScheduled();
    await app.jobs.runDue();
    expect(remindersTo(app, first.seller)).toHaveLength(2);
    expect(remindersTo(app, second.winner)).toHaveLength(2);
  });

  it("skip the 7-day reminder when 14 days have already passed", async () => {
    const app = createTestApp();
    const { sale, seller, winner } = await givenOpenSale(app);
    app.jobs.discard(() => true);

    app.clock.set(at(sale, 15));
    await app.jobs.runScheduled();
    await app.jobs.runDue();

    expect(remindersTo(app, seller)).toHaveLength(1);
    expect(remindersTo(app, winner)).toHaveLength(1);
    expect(app.saleEvents.filter((event) => event.type === "SALE_REMINDER")).toEqual([
      expect.objectContaining({ daysUnresolved: 14 }),
    ]);
  });
});

describe("the Sale hook", () => {
  it("logs a failing subscriber without undoing the change or stopping the others", async () => {
    const app = createTestApp();
    app.deps.saleEvents.subscribe(() => {
      throw new Error("Conversations are down");
    });
    const later: string[] = [];
    app.deps.saleEvents.subscribe((event) => {
      later.push(event.type);
    });
    const { sale, winner } = await givenSale(app);

    await confirm(app, sale, winner).expect(200);

    expect(later).toEqual(["SALE_CREATED", "SALE_CONFIRMED"]);
    expect(app.logs.lines.filter((line) => line.msg === "A Sale event subscriber failed")).toEqual([
      expect.objectContaining({ event: "SALE_CREATED", saleId: sale.id }),
      expect.objectContaining({ event: "SALE_CONFIRMED", saleId: sale.id }),
    ]);
  });
});
