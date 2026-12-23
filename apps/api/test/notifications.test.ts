import { describe, expect, it } from "vitest";
import { AuctionJob } from "../src/modules/auctions/auction-jobs.ts";
import { createAuction, reachEndTime } from "./support/auctions.ts";
import { buyNow, placeBid } from "./support/bids.ts";
import { connect, join, listen, record } from "./support/realtime.ts";
import { logInAs, signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

type TestApp = ReturnType<typeof createTestApp>;
type Party = Awaited<ReturnType<typeof signIn>>;
interface NotificationBody {
  id: string;
  type: string;
  title: string;
  body: string;
  link: string;
  count: number;
  readAt: string | null;
  createdAt: string;
  updatedAt: string;
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;

const notificationsOf = async (app: TestApp, user: Party, query = "") =>
  (await app.http.get(`/api/v1/notifications${query}`).set(user.auth).expect(200)).body as {
    items: NotificationBody[];
    unreadCount: number;
    hasMore: boolean;
  };
const typesOf = async (app: TestApp, user: Party) => (await notificationsOf(app, user)).items.map((item) => item.type);
const emailsTo = (app: TestApp, user: Party) => app.outbox.sent.filter((email) => email.to === user.user.email);

/** An Active Auction (Starting Bid GHS 50,000, Buy Now GHS 90,000) with two Bidders and its Seller. */
async function givenAuction(app: TestApp) {
  const { auction, seller } = await createAuction(app, { input: { startingBid: 5_000_000, buyNowPrice: 9_000_000 } });
  const kofi = await signIn(app, { firstName: "Kofi", lastName: "Boateng" });
  const esi = await signIn(app, { firstName: "Esi", lastName: "Owusu" });
  return { auction, seller, kofi, esi };
}

/** Esi wins an Auction at its end time over Kofi (sessions are fresh afterwards). */
async function givenAuctionWon(app: TestApp) {
  const { auction, seller, kofi, esi } = await givenAuction(app);
  await placeBid(app, auction, kofi, 5_000_000).expect(201);
  await placeBid(app, auction, esi, 5_100_000).expect(201);
  reachEndTime(app, auction);
  await app.jobs.runDue();
  const parties = {
    seller: await logInAs(app, seller.user),
    winner: await logInAs(app, esi.user),
    outbid: await logInAs(app, kofi.user),
  };
  const sale = (await app.http.get("/api/v1/sales").set(parties.winner.auth).expect(200)).body.items[0] as { id: string };
  return { auction, sale, ...parties };
}

describe("outbid", () => {
  it("tells the Bidder who held the Current Bid that they were outbid", async () => {
    const app = createTestApp();
    const { auction, seller, kofi, esi } = await givenAuction(app);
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

  it("merges repeated outbids on one Auction within a minute into one notification and one email", async () => {
    const app = createTestApp();
    const { auction, kofi, esi } = await givenAuction(app);
    await placeBid(app, auction, kofi, 5_000_000).expect(201);
    await placeBid(app, auction, esi, 5_100_000).expect(201);
    const first = app.clock.now();
    await app.jobs.runDue();

    app.clock.advanceBy(30 * SECOND);
    await placeBid(app, auction, kofi, 5_200_000).expect(201);
    await placeBid(app, auction, esi, 5_300_000).expect(201);
    await app.jobs.runDue();

    const { items, unreadCount } = await notificationsOf(app, kofi);
    expect(items).toEqual([
      expect.objectContaining({
        type: "OUTBID",
        count: 2,
        body: "You were outbid 2 times. The Current Bid is now GH₵53,000.00.",
        createdAt: first.toISOString(),
        updatedAt: app.clock.now().toISOString(),
      }),
    ]);
    expect(unreadCount).toBe(1);
    expect(emailsTo(app, kofi)).toHaveLength(1);

    // A minute after the first, a new outbid is a new notification (and email).
    app.clock.set(new Date(first.getTime() + MINUTE));
    await placeBid(app, auction, kofi, 5_400_000).expect(201);
    await placeBid(app, auction, esi, 5_500_000).expect(201);
    await app.jobs.runDue();

    expect((await notificationsOf(app, kofi)).items.map((item) => item.count)).toEqual([1, 2]);
    expect(emailsTo(app, kofi)).toHaveLength(2);
  });

  it("starts a new notification once the previous one was read", async () => {
    const app = createTestApp();
    const { auction, kofi, esi } = await givenAuction(app);
    await placeBid(app, auction, kofi, 5_000_000).expect(201);
    await placeBid(app, auction, esi, 5_100_000).expect(201);
    await app.http.post("/api/v1/notifications/read-all").set(kofi.auth).expect(200);

    await placeBid(app, auction, kofi, 5_200_000).expect(201);
    await placeBid(app, auction, esi, 5_300_000).expect(201);

    expect((await notificationsOf(app, kofi)).items.map((item) => [item.count, item.readAt === null])).toEqual([
      [1, true],
      [1, false],
    ]);
  });

  it("tells the high bidder when someone else uses Buy Now, but not a high bidder who buys it themselves", async () => {
    const app = createTestApp();
    const { auction, kofi, esi } = await givenAuction(app);
    await placeBid(app, auction, kofi, 5_000_000).expect(201);

    await buyNow(app, auction, esi).expect(200);

    expect((await notificationsOf(app, kofi)).items).toEqual([
      expect.objectContaining({ type: "OUTBID", body: "It was bought with Buy Now for GH₵90,000.00." }),
    ]);

    const other = await givenAuction(app);
    await placeBid(app, other.auction, other.kofi, 5_000_000).expect(201);
    await buyNow(app, other.auction, other.kofi).expect(200);
    expect(await typesOf(app, other.kofi)).toEqual([]);
  });
});

describe("Auction closed", () => {
  it("tells the Winner they won and the Seller their Auction sold, both linking to the Sale", async () => {
    const app = createTestApp();
    const { auction, sale, seller, winner, outbid } = await givenAuctionWon(app);

    expect((await notificationsOf(app, winner)).items).toEqual([
      expect.objectContaining({
        type: "AUCTION_WON",
        title: "You won 2018 Toyota Corolla LE, one owner",
        body: expect.stringContaining("Your winning Bid was GH₵51,000.00."),
        link: `/sales/${sale.id}`,
      }),
    ]);
    expect((await notificationsOf(app, seller)).items).toEqual([
      expect.objectContaining({
        type: "AUCTION_CLOSED",
        title: "Your 2018 Toyota Corolla LE, one owner sold",
        body: expect.stringContaining("It sold for GH₵51,000.00."),
        link: `/sales/${sale.id}`,
      }),
    ]);
    // The outbid, and the close of the Auction they watch since bidding (#29); the Sale summary message in
    // the Winner's Conversation adds no "New message".
    expect(await typesOf(app, outbid)).toEqual(["WATCHED_AUCTION_CLOSED", "OUTBID"]);
    expect(auction.id).toBeDefined();
  });

  it("tells them once even when the after-close job runs again", async () => {
    const app = createTestApp();
    const { auction, winner, seller } = await givenAuctionWon(app);

    await app.jobs.run(AuctionJob.closed, { auctionId: auction.id });
    await app.jobs.runScheduled();
    await app.jobs.runDue();

    expect(await typesOf(app, winner)).toEqual(["AUCTION_WON"]);
    expect(await typesOf(app, seller)).toEqual(["AUCTION_CLOSED"]);
    expect(emailsTo(app, winner).filter((email) => /You won/.test(email.subject))).toHaveLength(1);
  });

  it("tells the Winner who used Buy Now", async () => {
    const app = createTestApp();
    const { auction, seller, esi } = await givenAuction(app);

    await buyNow(app, auction, esi).expect(200);
    await app.jobs.runDue();

    expect(await typesOf(app, esi)).toEqual(["AUCTION_WON"]);
    expect(await typesOf(app, seller)).toEqual(["AUCTION_CLOSED"]);
  });

  it("tells the Seller when their Auction went Unsold, but not when they closed it themselves", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app);
    reachEndTime(app, auction);
    await app.jobs.runDue();
    const fresh = await logInAs(app, seller.user);

    expect((await notificationsOf(app, fresh)).items).toEqual([
      expect.objectContaining({
        type: "AUCTION_CLOSED",
        title: "Your 2018 Toyota Corolla LE, one owner went Unsold",
        link: `/auctions/${auction.id}`,
      }),
    ]);

    const { auction: cancelled, seller: other } = await createAuction(app);
    await app.http.post(`/api/v1/auctions/${cancelled.id}/close`).set(other.auth).expect(200);
    await app.jobs.runDue();
    expect(await typesOf(app, other)).toEqual([]);
  });
});

describe("Sale changes", () => {
  it("tell the other party when one confirms, when the Sale is Completed, and when it Fell Through", async () => {
    const app = createTestApp();
    const { sale, seller, winner } = await givenAuctionWon(app);

    await app.http.post(`/api/v1/sales/${sale.id}/confirm`).set(seller.auth).expect(200);
    expect((await notificationsOf(app, winner)).items[0]).toMatchObject({
      type: "SALE_UPDATE",
      title: "Ama M. confirmed the Sale of 2018 Toyota Corolla LE, one owner",
      link: `/sales/${sale.id}`,
    });
    expect(await typesOf(app, seller)).toEqual(["AUCTION_CLOSED"]);

    await app.http.post(`/api/v1/sales/${sale.id}/confirm`).set(winner.auth).expect(200);
    expect((await notificationsOf(app, seller)).items[0]).toMatchObject({
      type: "SALE_UPDATE",
      title: "The Sale of 2018 Toyota Corolla LE, one owner is Completed",
    });

    const other = await givenAuctionWon(app);
    await app.http
      .post(`/api/v1/sales/${other.sale.id}/fell-through`)
      .set(other.winner.auth)
      .send({ reason: "The car was not as described." })
      .expect(200);
    expect((await notificationsOf(app, other.seller)).items[0]).toMatchObject({
      type: "SALE_UPDATE",
      title: "The Sale of 2018 Toyota Corolla LE, one owner fell through",
      body: 'Esi O. marked it Fell Through: "The car was not as described."',
    });
    expect(await typesOf(app, other.winner)).toEqual(["AUCTION_WON"]);
  });

  it("remind both parties of a Sale still open after 7 days, in the centre and by email", async () => {
    const app = createTestApp();
    const { sale, seller, winner } = await givenAuctionWon(app);

    app.clock.advanceBy(7 * DAY);
    await app.jobs.runDue();

    for (const party of [await logInAs(app, seller.user), await logInAs(app, winner.user)]) {
      expect((await notificationsOf(app, party)).items[0]).toMatchObject({
        type: "SALE_UPDATE",
        title: "Your Sale of 2018 Toyota Corolla LE, one owner is still open",
        link: `/sales/${sale.id}`,
      });
      expect(emailsTo(app, party).at(-1)).toMatchObject({ subject: "Your Sale of 2018 Toyota Corolla LE, one owner is still open" });
    }
  });
});

describe("Ratings", () => {
  it("tell the rated party once, not again when the Rating is edited", async () => {
    const app = createTestApp();
    const { sale, seller, winner } = await givenAuctionWon(app);
    await app.http.post(`/api/v1/sales/${sale.id}/confirm`).set(seller.auth).expect(200);
    await app.http.post(`/api/v1/sales/${sale.id}/confirm`).set(winner.auth).expect(200);
    const rate = (score: number, comment: string) =>
      app.http.put(`/api/v1/sales/${sale.id}/rating`).set(winner.auth).send({ score, comment });

    await rate(5, "Smooth handover, car as described.").expect(201);
    await rate(4, "Smooth handover.").expect(200);
    await app.jobs.runDue();

    const ratings = (await notificationsOf(app, seller)).items.filter((item) => item.type === "RATING_RECEIVED");
    expect(ratings).toEqual([
      expect.objectContaining({
        title: "Esi O. rated you 5 out of 5",
        body: 'For the Sale of 2018 Toyota Corolla LE, one owner: "Smooth handover, car as described."',
        link: `/sales/${sale.id}`,
      }),
    ]);
    expect(await typesOf(app, winner)).not.toContain("RATING_RECEIVED");
    expect(emailsTo(app, seller).filter((email) => /rated you/.test(email.subject))).toHaveLength(1);
  });
});

/** Kofi asked the Seller of a new Auction; returns the Conversation. */
async function givenConversation(app: TestApp) {
  const { auction, seller } = await createAuction(app);
  const kofi = await signIn(app, { firstName: "Kofi", lastName: "Boateng" });
  const conversation = (await app.http.post(`/api/v1/auctions/${auction.id}/conversation`).set(kofi.auth).expect(201)).body as {
    id: string;
  };
  return { auction, seller, kofi, conversation };
}
const send = (app: TestApp, conversation: { id: string }, user: Party, body: string) =>
  app.http.post(`/api/v1/conversations/${conversation.id}/messages`).set(user.auth).send({ body }).expect(201);

describe("new messages", () => {
  it("tell the recipient, merging messages in one Conversation into one notification while unread", async () => {
    const app = createTestApp();
    const { seller, kofi, conversation } = await givenConversation(app);

    await send(app, conversation, kofi, "Is the price negotiable?");
    app.clock.advanceBy(MINUTE);
    await send(app, conversation, kofi, "I can come on Saturday.");
    await app.jobs.runDue();

    expect((await notificationsOf(app, seller)).items).toEqual([
      expect.objectContaining({
        type: "NEW_MESSAGE",
        title: "2 new messages from Kofi B.",
        body: "About 2018 Toyota Corolla LE, one owner: I can come on Saturday.",
        link: `/conversations/${conversation.id}`,
        count: 2,
      }),
    ]);
    expect(await typesOf(app, kofi)).toEqual([]);
    // One email, sent when its job ran, with the notification as it was then.
    expect(emailsTo(app, seller)).toEqual([expect.objectContaining({ subject: "2 new messages from Kofi B." })]);
  });

  it("are marked read when the recipient reads the Conversation", async () => {
    const app = createTestApp();
    const { seller, kofi, conversation } = await givenConversation(app);
    await send(app, conversation, kofi, "Is the price negotiable?");

    await app.http.post(`/api/v1/conversations/${conversation.id}/read`).set(seller.auth).expect(200);

    const { items, unreadCount } = await notificationsOf(app, seller);
    expect(items[0]?.readAt).toBe(app.clock.now().toISOString());
    expect(unreadCount).toBe(0);
  });
});

describe("the notification centre", () => {
  it("marks one notification read, or all of them; only the owner can", async () => {
    const app = createTestApp();
    const { auction, kofi, esi } = await givenAuction(app);
    const other = await givenAuction(app);
    await placeBid(app, auction, kofi, 5_000_000).expect(201);
    await placeBid(app, auction, esi, 5_100_000).expect(201);
    await placeBid(app, other.auction, kofi, 5_000_000).expect(201);
    await placeBid(app, other.auction, esi, 5_100_000).expect(201);
    const [latest, earlier] = (await notificationsOf(app, kofi)).items as [NotificationBody, NotificationBody];

    expect((await app.http.post(`/api/v1/notifications/${latest.id}/read`).set(esi.auth).expect(404)).body.code).toBe(
      "NOTIFICATION_NOT_FOUND",
    );
    await app.http.post("/api/v1/notifications/not-a-uuid/read").set(kofi.auth).expect(404);
    const read = await app.http.post(`/api/v1/notifications/${latest.id}/read`).set(kofi.auth).expect(200);
    expect(read.body).toEqual({ ...latest, readAt: app.clock.now().toISOString() });
    await app.http.post(`/api/v1/notifications/${latest.id}/read`).set(kofi.auth).expect(200);
    expect((await app.http.get("/api/v1/notifications/unread-count").set(kofi.auth).expect(200)).body).toEqual({ unreadCount: 1 });

    expect((await app.http.post("/api/v1/notifications/read-all").set(kofi.auth).expect(200)).body).toEqual({ unreadCount: 0 });
    expect((await notificationsOf(app, kofi)).items.map((item) => item.id)).toEqual([latest.id, earlier.id]);
    expect((await notificationsOf(app, kofi)).items.every((item) => item.readAt !== null)).toBe(true);
    await app.http.get("/api/v1/notifications").expect(401);
  });

  it("lists a page at a time, latest event first", async () => {
    const app = createTestApp();
    const { kofi, esi } = await givenAuction(app);
    for (let i = 0; i < 3; i++) {
      const { auction } = await createAuction(app);
      await placeBid(app, auction, kofi, 5_000_000).expect(201);
      await placeBid(app, auction, esi, 5_100_000).expect(201);
      app.clock.advanceBy(SECOND);
    }
    const all = (await notificationsOf(app, kofi)).items.map((item) => item.id);

    const first = await notificationsOf(app, kofi, "?limit=2");
    expect(first.items.map((item) => item.id)).toEqual(all.slice(0, 2));
    expect(first.hasMore).toBe(true);
    const second = await notificationsOf(app, kofi, `?limit=2&before=${all[1]}`);
    expect(second.items.map((item) => item.id)).toEqual(all.slice(2));
    expect(second.hasMore).toBe(false);
    expect(second.unreadCount).toBe(3);
  });
});

describe("email preferences", () => {
  it("are on for every type by default", async () => {
    const app = createTestApp();
    const ama = await signIn(app);

    const { body } = await app.http.get("/api/v1/notifications/preferences").set(ama.auth).expect(200);

    expect(body.preferences).toEqual(
      [
        "OUTBID",
        "WATCHED_AUCTION_ENDING",
        "WATCHED_AUCTION_CLOSED",
        "AUCTION_WON",
        "AUCTION_CLOSED",
        "NEW_MESSAGE",
        "SALE_UPDATE",
        "RATING_RECEIVED",
        "AUCTION_REMOVED",
        "BIDS_VOIDED",
        "PLAN_EXPIRING",
        "PLAN_LAPSED",
      ].map((type) => ({ type, email: true })),
    );
  });

  it("send an email copy of each new notification, linking to it in the web app", async () => {
    const app = createTestApp();
    const { auction, kofi, esi } = await givenAuction(app);
    await placeBid(app, auction, kofi, 5_000_000).expect(201);
    await placeBid(app, auction, esi, 5_100_000).expect(201);
    expect(emailsTo(app, kofi)).toEqual([]);

    await app.jobs.runDue();

    expect(emailsTo(app, kofi)).toEqual([
      expect.objectContaining({
        subject: "You were outbid on 2018 Toyota Corolla LE, one owner",
        text: expect.stringContaining(`${app.deps.config.WEB_APP_URL}/auctions/${auction.id}`),
      }),
    ]);
    expect(emailsTo(app, kofi)[0]?.text).toContain("The Current Bid is now GH₵51,000.00.");
  });

  it("switch email off per type: the notification is still stored, only the email is skipped", async () => {
    const app = createTestApp();
    const { auction, kofi, esi } = await givenAuction(app);

    const updated = await app.http
      .patch("/api/v1/notifications/preferences")
      .set(kofi.auth)
      .send({ preferences: [{ type: "OUTBID", email: false }] })
      .expect(200);
    expect(updated.body.preferences).toContainEqual({ type: "OUTBID", email: false });
    expect(updated.body.preferences).toContainEqual({ type: "AUCTION_WON", email: true });

    await placeBid(app, auction, kofi, 5_000_000).expect(201);
    await placeBid(app, auction, esi, 5_100_000).expect(201);
    await buyNow(app, auction, kofi).expect(200);
    await app.jobs.runDue();

    expect(await typesOf(app, kofi)).toEqual(["AUCTION_WON", "OUTBID"]);
    expect(emailsTo(app, kofi).map((email) => email.subject)).toEqual(["You won 2018 Toyota Corolla LE, one owner"]);
  });

  it("apply when the email is sent: switching off before the job runs skips it", async () => {
    const app = createTestApp();
    const { auction, kofi, esi } = await givenAuction(app);
    await placeBid(app, auction, kofi, 5_000_000).expect(201);
    await placeBid(app, auction, esi, 5_100_000).expect(201);

    await app.http
      .patch("/api/v1/notifications/preferences")
      .set(kofi.auth)
      .send({ preferences: [{ type: "OUTBID", email: false }] })
      .expect(200);
    await app.jobs.runDue();

    expect(emailsTo(app, kofi)).toEqual([]);
  });

  it("refuse unknown types and repeated types", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const update = (body: object) => app.http.patch("/api/v1/notifications/preferences").set(ama.auth).send(body);

    expect((await update({ preferences: [{ type: "SPAM", email: false }] }).expect(400)).body.code).toBe("VALIDATION_FAILED");
    await update({
      preferences: [
        { type: "OUTBID", email: false },
        { type: "OUTBID", email: true },
      ],
    }).expect(400);
    await update({ preferences: [] }).expect(400);
  });

  it("send each email once, even when its job runs twice", async () => {
    const app = createTestApp();
    const { auction, kofi, esi } = await givenAuction(app);
    await placeBid(app, auction, kofi, 5_000_000).expect(201);
    await placeBid(app, auction, esi, 5_100_000).expect(201);
    const job = app.jobs.pending.find((pending) => pending.name === "notification-email");

    await Promise.all([app.jobs.run("notification-email", job?.data), app.jobs.run("notification-email", job?.data)]);
    await app.jobs.runDue();

    expect(emailsTo(app, kofi)).toHaveLength(1);
  });
});

describe("the user's room", () => {
  it("is private to its user", async () => {
    const app = createTestApp();
    const origin = await listen(app);
    const [ama, kofi] = [await signIn(app), await signIn(app)];

    expect(await join(await connect(origin, { token: ama.accessToken }), `user:${ama.user.id}`)).toEqual({ ok: true });
    expect(await join(await connect(origin, { token: kofi.accessToken }), `user:${ama.user.id}`)).toMatchObject({
      ok: false,
      code: "FORBIDDEN",
    });
    expect(await join(await connect(origin), `user:${ama.user.id}`)).toMatchObject({ ok: false, code: "FORBIDDEN" });
  });

  it("receives each notification as it happens, and read marks from any device", async () => {
    const app = createTestApp();
    const origin = await listen(app);
    const { auction, kofi, esi } = await givenAuction(app);
    const socket = await connect(origin, { token: kofi.accessToken });
    await join(socket, `user:${kofi.user.id}`);
    const events = record(socket);
    await placeBid(app, auction, kofi, 5_000_000).expect(201);

    await placeBid(app, auction, esi, 5_100_000).expect(201);

    const [notification] = (await notificationsOf(app, kofi)).items as [NotificationBody];
    expect(await events.next()).toEqual({ event: "NOTIFICATION", message: { notification, unreadCount: 1 } });

    await app.http.post("/api/v1/notifications/read-all").set(kofi.auth).expect(200);
    expect(await events.next()).toEqual({
      event: "NOTIFICATIONS_READ",
      message: { ids: null, readAt: app.clock.now().toISOString(), unreadCount: 0 },
    });
  });

  it("receives the unread message total when a message arrives and when the Conversation is read", async () => {
    const app = createTestApp();
    const origin = await listen(app);
    const { seller, kofi, conversation } = await givenConversation(app);
    const socket = await connect(origin, { token: seller.accessToken });
    await join(socket, `user:${seller.user.id}`);
    const events = record(socket);

    await send(app, conversation, kofi, "Is the price negotiable?");
    expect(await events.next()).toEqual({ event: "MESSAGES_UNREAD", message: { unreadTotal: 1 } });
    expect((await events.next()).event).toBe("NOTIFICATION");

    await app.http.post(`/api/v1/conversations/${conversation.id}/read`).set(seller.auth).expect(200);
    expect(await events.next()).toEqual({ event: "MESSAGES_UNREAD", message: { unreadTotal: 0 } });
    expect(await events.next()).toMatchObject({ event: "NOTIFICATIONS_READ", message: { unreadCount: 0 } });
  });
});

describe("logging out", () => {
  const disconnected = (socket: Awaited<ReturnType<typeof connect>>) =>
    new Promise<string>((resolve) => socket.once("disconnect", (reason) => resolve(reason)));

  it("disconnects the session's sockets, so its user room stops receiving", async () => {
    const app = createTestApp();
    const origin = await listen(app);
    const ama = await signIn(app);
    const other = await logInAs(app, ama.user);
    const socket = await connect(origin, { token: ama.accessToken });
    const otherSocket = await connect(origin, { token: other.accessToken });
    await join(socket, `user:${ama.user.id}`);
    const closed = disconnected(socket);

    await app.http.post("/api/v1/auth/logout").set(ama.auth).expect(204);

    expect(await closed).toBe("io server disconnect");
    expect(otherSocket.connected).toBe(true);
  });

  it("everywhere disconnects every socket of the user", async () => {
    const app = createTestApp();
    const origin = await listen(app);
    const ama = await signIn(app);
    const other = await logInAs(app, ama.user);
    const closed = [
      disconnected(await connect(origin, { token: ama.accessToken })),
      disconnected(await connect(origin, { token: other.accessToken })),
    ];
    const bystander = await connect(origin, { token: (await signIn(app)).accessToken });

    await app.http.post("/api/v1/auth/logout-everywhere").set(ama.auth).expect(204);

    expect(await Promise.all(closed)).toEqual(["io server disconnect", "io server disconnect"]);
    expect(bystander.connected).toBe(true);
  });

  it("by changing the password disconnects the other sessions' sockets", async () => {
    const app = createTestApp();
    const origin = await listen(app);
    const ama = await signIn(app);
    const other = await logInAs(app, ama.user);
    const current = await connect(origin, { token: ama.accessToken });
    const closed = disconnected(await connect(origin, { token: other.accessToken }));

    await app.http
      .post("/api/v1/me/password")
      .set(ama.auth)
      .send({ currentPassword: ama.user.password, newPassword: "a brand new passphrase" })
      .expect(204);

    expect(await closed).toBe("io server disconnect");
    expect(current.connected).toBe(true);
  });
});
