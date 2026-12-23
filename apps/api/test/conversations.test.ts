import { describe, expect, it } from "vitest";
import { AuctionJob } from "../src/modules/auctions/auction-jobs.ts";
import type { ConversationEvent } from "../src/modules/conversations/conversation-events.ts";
import { createAuction, reachEndTime } from "./support/auctions.ts";
import { placeBid } from "./support/bids.ts";
import { givenSubscription } from "./support/plans.ts";
import { connect, join, listen, record } from "./support/realtime.ts";
import { logInAs, signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

type TestApp = ReturnType<typeof createTestApp>;
type Party = Awaited<ReturnType<typeof signIn>>;

const askTheSeller = (app: TestApp, auction: { id: string }, user: Party) =>
  app.http.post(`/api/v1/auctions/${auction.id}/conversation`).set(user.auth);

describe("Ask the Seller", () => {
  it("opens a Conversation about the Auction between the caller and its Seller", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app);
    const kofi = await signIn(app, { firstName: "Kofi", lastName: "Boateng" });

    const response = await askTheSeller(app, auction, kofi).expect(201);

    expect(response.body).toMatchObject({
      id: expect.any(String),
      auction: { id: auction.id, title: "2018 Toyota Corolla LE, one owner", vehicle: { make: "Toyota" } },
      role: "ENQUIRER",
      seller: { id: seller.user.id, displayName: "Ama M.", role: "SELLER", lastReadAt: null },
      enquirer: { id: kofi.user.id, displayName: "Kofi B.", role: "ENQUIRER", lastReadAt: null },
      otherParty: { id: seller.user.id, displayName: "Ama M." },
      unreadCount: 0,
      lastMessage: null,
      createdAt: app.clock.now().toISOString(),
    });
    expect(response.body.auction.coverPhoto).toMatchObject({ url: expect.any(String) });
  });

  it("reuses the caller's Conversation: one per Auction per user", async () => {
    const app = createTestApp();
    const { auction } = await createAuction(app);
    const [kofi, esi] = [await signIn(app), await signIn(app)];

    const first = await askTheSeller(app, auction, kofi).expect(201);
    const again = await askTheSeller(app, auction, kofi).expect(200);
    const other = await askTheSeller(app, auction, esi).expect(201);

    expect(again.body.id).toBe(first.body.id);
    expect(other.body.id).not.toBe(first.body.id);
  });

  it("refuses the Seller (no Conversation with themselves), unverified users and unknown Auctions", async () => {
    const app = createTestApp();
    const { auction, seller } = await createAuction(app);
    const unverified = await signIn(app, { verified: false });

    const own = await askTheSeller(app, auction, seller).expect(403);
    expect(own.body.code).toBe("OWN_AUCTION");
    expect((await askTheSeller(app, auction, unverified).expect(403)).body.code).toBe("EMAIL_NOT_VERIFIED");
    expect((await askTheSeller(app, { id: "0196e5a0-0000-7000-8000-000000000000" }, unverified).expect(403)).body.code).toBe(
      "EMAIL_NOT_VERIFIED",
    );
    const kofi = await signIn(app);
    expect((await askTheSeller(app, { id: "0196e5a0-0000-7000-8000-000000000000" }, kofi).expect(404)).body.code).toBe(
      "AUCTION_NOT_FOUND",
    );
    expect((await askTheSeller(app, { id: "not-a-uuid" }, kofi).expect(404)).body.code).toBe("AUCTION_NOT_FOUND");
    await app.http.post(`/api/v1/auctions/${auction.id}/conversation`).expect(401);
  });
});

/** A Conversation Kofi opened with the Seller of a new Auction, plus an outsider. */
async function givenConversation(app: TestApp) {
  const { auction, seller } = await createAuction(app);
  const kofi = await signIn(app, { firstName: "Kofi", lastName: "Boateng" });
  const outsider = await signIn(app, { firstName: "Yaw" });
  const conversation = (await askTheSeller(app, auction, kofi).expect(201)).body as { id: string };
  return { auction, seller, kofi, outsider, conversation };
}

const send = (app: TestApp, conversation: { id: string }, user: Party, body: object) =>
  app.http.post(`/api/v1/conversations/${conversation.id}/messages`).set(user.auth).send(body);
const messagesOf = async (app: TestApp, conversation: { id: string }, user: Party, query = "") =>
  (await app.http.get(`/api/v1/conversations/${conversation.id}/messages${query}`).set(user.auth).expect(200)).body as {
    items: Array<Record<string, unknown>>;
    hasMore: boolean;
  };
const conversationAs = async (app: TestApp, conversation: { id: string }, user: Party) =>
  (await app.http.get(`/api/v1/conversations/${conversation.id}`).set(user.auth).expect(200)).body;
const unreadTotal = async (app: TestApp, user: Party) =>
  (await app.http.get("/api/v1/conversations/unread-count").set(user.auth).expect(200)).body.unreadTotal as number;
const markRead = (app: TestApp, conversation: { id: string }, user: Party) =>
  app.http.post(`/api/v1/conversations/${conversation.id}/read`).set(user.auth);

describe("Messages", () => {
  it("are sent through REST by either participant and listed oldest first", async () => {
    const app = createTestApp();
    const { seller, kofi, conversation } = await givenConversation(app);

    const sent = await send(app, conversation, kofi, { body: "  Is the price negotiable?  " }).expect(201);
    app.clock.advanceBy(60_000);
    await send(app, conversation, seller, { body: "A little. Come and see it first." }).expect(201);

    expect(sent.body).toEqual({
      id: expect.any(String),
      conversationId: conversation.id,
      kind: "USER",
      sender: { id: kofi.user.id, displayName: "Kofi B." },
      body: "Is the price negotiable?",
      saleId: null,
      createdAt: "2026-01-01T09:00:00.000Z",
    });
    const { items, hasMore } = await messagesOf(app, conversation, seller);
    expect(items.map((message) => [(message.sender as { id: string }).id, message.body])).toEqual([
      [kofi.user.id, "Is the price negotiable?"],
      [seller.user.id, "A little. Come and see it first."],
    ]);
    expect(hasMore).toBe(false);
    expect(await messagesOf(app, conversation, kofi)).toEqual({ items, hasMore });
  });

  it("always come from the authenticated user: a sender in the body is refused", async () => {
    const app = createTestApp();
    const { seller, kofi, conversation } = await givenConversation(app);

    const spoofed = await send(app, conversation, kofi, { body: "I'll pay double", senderId: seller.user.id }).expect(400);
    expect(spoofed.body.code).toBe("VALIDATION_FAILED");
    await send(app, conversation, kofi, { body: "I'll pay double", sender: { id: seller.user.id } }).expect(400);

    expect((await messagesOf(app, conversation, seller)).items).toEqual([]);
  });

  it("must have a body of 1 to 2000 characters", async () => {
    const app = createTestApp();
    const { kofi, conversation } = await givenConversation(app);

    await send(app, conversation, kofi, { body: "   " }).expect(400);
    await send(app, conversation, kofi, {}).expect(400);
    await send(app, conversation, kofi, { body: "x".repeat(2001) }).expect(400);
    await send(app, conversation, kofi, { body: "x".repeat(2000) }).expect(201);
  });

  it("are paged backwards with `before`", async () => {
    const app = createTestApp();
    const { kofi, conversation } = await givenConversation(app);
    for (const n of [1, 2, 3, 4, 5]) await send(app, conversation, kofi, { body: `Message ${n}` }).expect(201);

    const latest = await messagesOf(app, conversation, kofi, "?limit=2");
    expect(latest.items.map((message) => message.body)).toEqual(["Message 4", "Message 5"]);
    expect(latest.hasMore).toBe(true);
    const older = await messagesOf(app, conversation, kofi, `?limit=2&before=${latest.items[0]?.id}`);
    expect(older.items.map((message) => message.body)).toEqual(["Message 2", "Message 3"]);
    const oldest = await messagesOf(app, conversation, kofi, `?limit=2&before=${older.items[0]?.id}`);
    expect(oldest).toMatchObject({ items: [{ body: "Message 1" }], hasMore: false });
  });
});

describe("Access", () => {
  it("is for the two participants only: everyone else gets 404, as for a Conversation that doesn't exist", async () => {
    const app = createTestApp();
    const { kofi, outsider, conversation } = await givenConversation(app);
    await send(app, conversation, kofi, { body: "Hello" }).expect(201);
    const missing = { id: "0196e5a0-0000-7000-8000-000000000000" };

    for (const target of [conversation, missing, { id: "nope" }]) {
      const base = `/api/v1/conversations/${target.id}`;
      for (const response of [
        await app.http.get(base).set(outsider.auth),
        await app.http.get(`${base}/messages`).set(outsider.auth),
        await send(app, target, outsider, { body: "Let me in" }),
        await markRead(app, target, outsider),
      ]) {
        expect(response.status).toBe(404);
        expect(response.body.code).toBe("CONVERSATION_NOT_FOUND");
      }
    }
    expect((await messagesOf(app, conversation, kofi)).items).toHaveLength(1);
    const inbox = (await app.http.get("/api/v1/conversations").set(outsider.auth).expect(200)).body;
    expect(inbox).toEqual({ groups: [], unreadTotal: 0 });
  });

  it("needs a signed-in user", async () => {
    const app = createTestApp();
    const { conversation } = await givenConversation(app);

    await app.http.get("/api/v1/conversations").expect(401);
    await app.http.get("/api/v1/conversations/unread-count").expect(401);
    await app.http.get(`/api/v1/conversations/${conversation.id}`).expect(401);
    await app.http.post(`/api/v1/conversations/${conversation.id}/messages`).send({ body: "Hi" }).expect(401);
  });
});

describe("Unread counts and read state", () => {
  it("counts the other participant's messages until the Conversation is marked read", async () => {
    const app = createTestApp();
    const { seller, kofi, conversation } = await givenConversation(app);

    await send(app, conversation, kofi, { body: "Hello" }).expect(201);
    await send(app, conversation, kofi, { body: "Is it still available?" }).expect(201);

    expect(await unreadTotal(app, seller)).toBe(2);
    expect(await unreadTotal(app, kofi)).toBe(0);
    expect(await conversationAs(app, conversation, seller)).toMatchObject({
      unreadCount: 2,
      lastMessage: { body: "Is it still available?" },
    });

    app.clock.advanceBy(5 * 60_000);
    const read = await markRead(app, conversation, seller).expect(200);
    expect(read.body).toMatchObject({ unreadCount: 0, seller: { lastReadAt: "2026-01-01T09:05:00.000Z" } });
    expect(await unreadTotal(app, seller)).toBe(0);

    // A message after the read mark is unread, even within the same instant.
    await send(app, conversation, kofi, { body: "Hello?" }).expect(201);
    expect(await unreadTotal(app, seller)).toBe(1);
  });

  it("treats sending as reading everything before it, and shows each participant's last read time", async () => {
    const app = createTestApp();
    const { seller, kofi, conversation } = await givenConversation(app);
    await send(app, conversation, kofi, { body: "Hello" }).expect(201);
    app.clock.advanceBy(60_000);

    await send(app, conversation, seller, { body: "Hi Kofi" }).expect(201);

    expect(await unreadTotal(app, seller)).toBe(0);
    expect(await unreadTotal(app, kofi)).toBe(1);
    expect(await conversationAs(app, conversation, kofi)).toMatchObject({
      seller: { lastReadAt: "2026-01-01T09:01:00.000Z" },
      enquirer: { lastReadAt: "2026-01-01T09:00:00.000Z" },
      unreadCount: 1,
    });
  });

  it("totals unread messages across Conversations", async () => {
    const app = createTestApp();
    const { auction, seller, kofi, conversation } = await givenConversation(app);
    const esi = await signIn(app);
    const esis = (await askTheSeller(app, auction, esi).expect(201)).body;

    await send(app, conversation, kofi, { body: "One" }).expect(201);
    await send(app, esis, esi, { body: "Two" }).expect(201);
    await send(app, esis, esi, { body: "Three" }).expect(201);

    expect(await unreadTotal(app, seller)).toBe(3);
    await markRead(app, esis, seller).expect(200);
    expect(await unreadTotal(app, seller)).toBe(1);
  });
});

describe("Inbox", () => {
  it("groups Conversations with messages by Auction, latest first, with a thumbnail, preview and unread counts", async () => {
    const app = createTestApp();
    const seller = await signIn(app, { firstName: "Ama" });
    await givenSubscription(app, seller.user, "PREMIUM");
    const { auction: corolla } = await createAuction(app, { seller });
    const { auction: hilux } = await createAuction(app, { seller, input: { title: "2015 Toyota Hilux" } });
    const [kofi, esi, yaw] = [
      await signIn(app, { firstName: "Kofi" }),
      await signIn(app, { firstName: "Esi" }),
      await signIn(app, { firstName: "Yaw" }),
    ];
    const kofiCorolla = (await askTheSeller(app, corolla, kofi).expect(201)).body;
    const esiCorolla = (await askTheSeller(app, corolla, esi).expect(201)).body;
    const kofiHilux = (await askTheSeller(app, hilux, kofi).expect(201)).body;
    await askTheSeller(app, hilux, yaw).expect(201); // never wrote: not in anyone's inbox

    await send(app, kofiCorolla, kofi, { body: "Corolla question" }).expect(201);
    app.clock.advanceBy(60_000);
    await send(app, kofiHilux, kofi, { body: "Hilux question" }).expect(201);
    app.clock.advanceBy(60_000);
    await send(app, esiCorolla, esi, { body: "Is the Corolla still available?" }).expect(201);

    const inbox = (await app.http.get("/api/v1/conversations").set(seller.auth).expect(200)).body;
    expect(inbox.unreadTotal).toBe(3);
    expect(inbox.groups).toMatchObject([
      {
        auction: { id: corolla.id, title: "2018 Toyota Corolla LE, one owner", coverPhoto: { url: expect.any(String) } },
        unreadCount: 2,
        conversations: [
          { id: esiCorolla.id, role: "SELLER", otherParty: { id: esi.user.id }, unreadCount: 1, lastMessage: { body: "Is the Corolla still available?" } },
          { id: kofiCorolla.id, otherParty: { id: kofi.user.id }, unreadCount: 1, lastMessage: { body: "Corolla question" } },
        ],
      },
      { auction: { id: hilux.id, title: "2015 Toyota Hilux" }, unreadCount: 1, conversations: [{ id: kofiHilux.id }] },
    ]);
    expect(inbox.groups[1].conversations).toHaveLength(1);

    const kofis = (await app.http.get("/api/v1/conversations").set(kofi.auth).expect(200)).body;
    expect(kofis.groups.map((group: { auction: { id: string } }) => group.auction.id)).toEqual([hilux.id, corolla.id]);
    expect(kofis.unreadTotal).toBe(0);

    const onlyHilux = (await app.http.get(`/api/v1/conversations?auctionId=${hilux.id}`).set(seller.auth).expect(200)).body;
    expect(onlyHilux.groups.map((group: { auction: { id: string } }) => group.auction.id)).toEqual([hilux.id]);
  });
});

/** An Auction Esi is about to win: `closeWithWinner` bids and closes it, which opens the Sale. */
async function auctionWon(app: TestApp) {
  const { auction, seller } = await createAuction(app, { input: { startingBid: 5_000_000 } });
  const winner = await signIn(app, { firstName: "Esi", lastName: "Owusu" });
  return { auction, seller, winner };
}

/** Esi bids `amount`, the end time passes and the close jobs run (the Sale is created after close). */
async function closeWithWinner(app: TestApp, auction: { id: string; endsAt: string }, winner: Party, amount = 5_100_000) {
  await placeBid(app, auction, winner, amount).expect(201);
  reachEndTime(app, auction);
  await app.jobs.runDue();
}

describe("The Winner's Conversation", () => {
  it("opens when a Sale is created, with a system message summarising the Sale", async () => {
    const app = createTestApp();
    const { auction, seller, winner } = await auctionWon(app);

    await closeWithWinner(app, auction, winner, 5_100_000);

    const esi = await logInAs(app, winner.user);
    const ama = await logInAs(app, seller.user);
    const [sale] = (await app.http.get("/api/v1/sales").set(esi.auth).expect(200)).body.items;
    const inbox = (await app.http.get("/api/v1/conversations").set(esi.auth).expect(200)).body;
    expect(inbox.groups).toMatchObject([{ auction: { id: auction.id }, conversations: [{ role: "ENQUIRER", otherParty: { id: seller.user.id } }] }]);
    const conversation = inbox.groups[0].conversations[0];
    const { items } = await messagesOf(app, conversation, ama);
    expect(items).toEqual([
      {
        id: expect.any(String),
        conversationId: conversation.id,
        kind: "SYSTEM",
        sender: null,
        body: expect.stringContaining('Esi O. won "2018 Toyota Corolla LE, one owner" for GH₵51,000.00'),
        saleId: sale.id,
        createdAt: app.clock.now().toISOString(),
      },
    ]);
    expect(await unreadTotal(app, esi)).toBe(1);
    expect(await unreadTotal(app, ama)).toBe(1);
  });

  it("reuses the Conversation the Winner started with Ask the Seller", async () => {
    const app = createTestApp();
    const { auction, winner } = await auctionWon(app);
    const asked = (await askTheSeller(app, auction, winner).expect(201)).body;
    await send(app, asked, winner, { body: "Can I inspect it on Saturday?" }).expect(201);

    await closeWithWinner(app, auction, winner);

    const esi = await logInAs(app, winner.user);
    const inbox = (await app.http.get("/api/v1/conversations").set(esi.auth).expect(200)).body;
    expect(inbox.groups).toHaveLength(1);
    expect(inbox.groups[0].conversations.map((c: { id: string }) => c.id)).toEqual([asked.id]);
    const { items } = await messagesOf(app, asked, esi);
    expect(items.map((message) => message.kind)).toEqual(["USER", "SYSTEM"]);
  });

  it("gets the Sale summary only once, however often the Sale is announced", async () => {
    const app = createTestApp();
    const { auction, winner } = await auctionWon(app);
    await closeWithWinner(app, auction, winner);
    const [created] = app.saleEvents;
    if (!created) throw new Error("No Sale was created");

    await Promise.all([app.deps.saleEvents.publish(created), app.deps.saleEvents.publish(created)]);
    await app.jobs.run(AuctionJob.closed, { auctionId: auction.id });

    const esi = await logInAs(app, winner.user);
    const [group] = (await app.http.get("/api/v1/conversations").set(esi.auth).expect(200)).body.groups;
    expect(group.conversations).toHaveLength(1);
    expect((await messagesOf(app, group.conversations[0], esi)).items).toHaveLength(1);
  });

  it("gets its Sale summary from the sweep when the Sale event was lost", async () => {
    const app = createTestApp();
    const { auction, winner } = await auctionWon(app);
    const lost = app.deps.saleEvents.publish;
    app.deps.saleEvents.publish = async () => {};
    await closeWithWinner(app, auction, winner);
    app.deps.saleEvents.publish = lost;
    const esi = await logInAs(app, winner.user);
    expect((await app.http.get("/api/v1/conversations").set(esi.auth).expect(200)).body.groups).toEqual([]);

    await app.jobs.runScheduled();
    await app.jobs.runScheduled();

    const [group] = (await app.http.get("/api/v1/conversations").set(esi.auth).expect(200)).body.groups;
    expect((await messagesOf(app, group.conversations[0], esi)).items).toMatchObject([{ kind: "SYSTEM" }]);
    expect(app.logs.lines).toContainEqual(expect.objectContaining({ msg: "Conversations sweep posted missing Sale summaries", posted: 1 }));
  });

  it("is announced on the post-commit Conversation hook, for both participants", async () => {
    const app = createTestApp();
    const events: ConversationEvent[] = [];
    app.deps.conversationEvents.subscribe((event) => {
      events.push(event);
    });
    const { auction, seller, winner } = await auctionWon(app);

    await closeWithWinner(app, auction, winner);

    expect(events).toEqual([
      {
        type: "MESSAGE_SENT",
        conversation: { id: expect.any(String), auctionId: auction.id, sellerId: seller.user.id, enquirerId: winner.user.id },
        message: expect.objectContaining({ kind: "SYSTEM" }),
        recipientIds: [seller.user.id, winner.user.id],
      },
    ]);
  });
});

describe("Live messages", () => {
  it("are pushed to the Conversation's room after they are saved", async () => {
    const app = createTestApp();
    const { seller, kofi, conversation } = await givenConversation(app);
    const origin = await listen(app);
    const sellerSocket = await connect(origin, { token: seller.accessToken });
    expect(await join(sellerSocket, `conversation:${conversation.id}`)).toEqual({ ok: true });
    const events = record(sellerSocket);
    const hook: ConversationEvent[] = [];
    app.deps.conversationEvents.subscribe((event) => {
      hook.push(event);
    });

    const sent = await send(app, conversation, kofi, { body: "Hello, is it available?" }).expect(201);

    expect(await events.next()).toEqual({ event: "MESSAGE_SENT", message: sent.body });
    expect(hook).toEqual([
      {
        type: "MESSAGE_SENT",
        conversation: expect.objectContaining({ id: conversation.id }),
        message: sent.body,
        recipientIds: [seller.user.id],
      },
    ]);

    app.clock.advanceBy(1000);
    await markRead(app, conversation, seller).expect(200);
    expect(await events.next()).toEqual({
      event: "CONVERSATION_READ",
      message: { conversationId: conversation.id, userId: seller.user.id, lastReadAt: "2026-01-01T09:00:01.000Z" },
    });
  });

  it("can be followed only by the two participants", async () => {
    const app = createTestApp();
    const { kofi, outsider, conversation } = await givenConversation(app);
    const origin = await listen(app);
    const room = `conversation:${conversation.id}`;

    expect(await join(await connect(origin, { token: kofi.accessToken }), room)).toEqual({ ok: true });
    expect(await join(await connect(origin, { token: outsider.accessToken }), room)).toMatchObject({ ok: false, code: "ROOM_NOT_FOUND" });
    expect(await join(await connect(origin), room)).toMatchObject({ ok: false, code: "FORBIDDEN" });
    expect(await join(await connect(origin, { token: kofi.accessToken }), "conversation:nope")).toMatchObject({
      ok: false,
      code: "ROOM_NOT_FOUND",
    });
  });

  it("sends nothing for a message that was refused", async () => {
    const app = createTestApp();
    const { seller, kofi, outsider, conversation } = await givenConversation(app);
    const origin = await listen(app);
    const socket = await connect(origin, { token: kofi.accessToken });
    await join(socket, `conversation:${conversation.id}`);
    const events = record(socket);

    await send(app, conversation, outsider, { body: "Spam" }).expect(404);
    await send(app, conversation, kofi, { body: "" }).expect(400);
    await send(app, conversation, seller, { body: "Yes, it is." }).expect(201);

    expect(await events.next()).toMatchObject({ event: "MESSAGE_SENT", message: { body: "Yes, it is." } });
    expect(events.received).toHaveLength(1);
  });
});
