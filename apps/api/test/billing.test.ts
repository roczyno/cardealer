import { describe, expect, it } from "vitest";
import { createAuction } from "./support/auctions.ts";
import { buyPlan, checkout, deliverWebhook, paystackSignature, startCheckout } from "./support/billing.ts";
import { givenSubscription } from "./support/plans.ts";
import { logInAs, signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

type TestApp = ReturnType<typeof createTestApp>;
type Party = Awaited<ReturnType<typeof signIn>>;

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const at = (app: TestApp, ms: number) => new Date(app.clock.now().getTime() + ms).toISOString();
const myPlan = async (app: TestApp, user: Party) =>
  (await app.http.get("/api/v1/me/plan").set(user.auth).expect(200)).body as { plan: string; endsAt: string | null };
const paymentOf = async (app: TestApp, user: Party, reference: string) =>
  (await app.http.get(`/api/v1/billing/payments/${reference}`).set(user.auth).expect(200)).body as Record<string, unknown>;

describe("checkout", () => {
  it("starts a Paystack transaction for the configured price and records a pending Payment", async () => {
    const app = createTestApp({ env: { WEB_APP_URL: "https://cardealer.example" } });
    const ama = await signIn(app, { email: "ama@example.com" });

    const response = await checkout(app, ama, "STANDARD");

    expect(response.status).toBe(201);
    const { reference, authorizationUrl } = response.body as { reference: string; authorizationUrl: string };
    expect(authorizationUrl).toBe(`https://cardealer.example/api/v1/__fake-paystack__/checkout/${reference}`);
    expect(app.paystack.last?.started).toEqual({
      reference,
      email: "ama@example.com",
      amount: 15_000,
      currency: "GHS",
      callbackUrl: "https://cardealer.example/billing/callback",
      metadata: { userId: ama.user.id, plan: "STANDARD", cancel_action: "https://cardealer.example/billing" },
    });
    const payment = await app.http.get(`/api/v1/billing/payments/${reference}`).set(ama.auth).expect(200);
    expect(payment.body).toEqual({
      reference,
      plan: "STANDARD",
      amount: 15_000,
      currency: "GHS",
      status: "PENDING",
      failureReason: null,
      channel: null,
      createdAt: app.clock.now().toISOString(),
      paidAt: null,
      periodStartsAt: null,
      periodEndsAt: null,
    });
  });

  it("never takes the amount from the client", async () => {
    const app = createTestApp();
    const ama = await signIn(app);

    const response = await app.http.post("/api/v1/billing/checkout").set(ama.auth).send({ plan: "PREMIUM", amount: 100 });

    expect(response.status).toBe(400);
    expect(response.body.code).toBe("VALIDATION_FAILED");
    expect(app.paystack.transactions.size).toBe(0);
  });

  it("charges the Premium price from config", async () => {
    const app = createTestApp({ env: { PLAN_PREMIUM_PRICE_PESEWAS: "45000" } });
    const ama = await signIn(app);

    await checkout(app, ama, "PREMIUM").expect(201);

    expect(app.paystack.last?.started).toMatchObject({ amount: 45_000, currency: "GHS", metadata: { plan: "PREMIUM" } });
  });

  it("is only for Verified Users, and Free can't be bought", async () => {
    const app = createTestApp();
    const unverified = await signIn(app, { verified: false });
    const ama = await signIn(app);

    expect((await checkout(app, unverified, "STANDARD")).body.code).toBe("EMAIL_NOT_VERIFIED");
    expect((await checkout(app, ama, "FREE")).status).toBe(400);
    await app.http.post("/api/v1/billing/checkout").send({ plan: "STANDARD" }).expect(401);
  });

  it("fails the Payment and says so when Paystack is unavailable", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    app.paystack.failNext();

    const response = await checkout(app, ama, "STANDARD");

    expect(response.status).toBe(502);
    expect(response.body).toEqual({
      code: "PAYMENT_PROVIDER_UNAVAILABLE",
      message: "Paystack could not start the payment right now. Try again in a moment.",
    });
    const history = await app.http.get("/api/v1/billing/payments").set(ama.auth).expect(200);
    expect(history.body.items).toEqual([
      expect.objectContaining({ status: "FAILED", failureReason: "Paystack could not start the payment." }),
    ]);
  });

  it("refuses a lower Plan while a higher one is running", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    await givenSubscription(app, ama.user, "PREMIUM", { endsAt: new Date("2026-01-20T12:00:00.000Z") });

    const response = await checkout(app, ama, "STANDARD");

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      code: "PLAN_DOWNGRADE_WHILE_ACTIVE",
      message: "You're on the Premium Plan until 20 January 2026. Renew it, or buy the Standard Plan once it ends.",
    });
  });
});

describe("Paystack webhook", () => {
  it("puts the Seller on the Plan for 30 days once Paystack reports the payment, and records the receipt", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const reference = await startCheckout(app, ama, "STANDARD");
    app.clock.advanceBy(2 * 60 * 1000);

    const delivered = await deliverWebhook(app, app.paystack.pay(reference, { channel: "mobile_money" }));

    expect(delivered.status).toBe(200);
    expect(delivered.body).toEqual({ received: true });
    expect(await myPlan(app, ama)).toMatchObject({ plan: "STANDARD", endsAt: at(app, 30 * DAY) });
    expect(await paymentOf(app, ama, reference)).toMatchObject({
      status: "SUCCEEDED",
      channel: "mobile_money",
      paidAt: app.clock.now().toISOString(),
      periodStartsAt: app.clock.now().toISOString(),
      periodEndsAt: at(app, 30 * DAY),
    });
  });

  it("rejects a body whose signature doesn't match, and applies nothing", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const reference = await startCheckout(app, ama, "PREMIUM");
    const event = app.paystack.pay(reference);
    const forged = JSON.stringify(event);

    const unsigned = await deliverWebhook(app, event, { signature: null });
    const wrongKey = await deliverWebhook(app, event, { signature: "ab".repeat(64) });
    const otherBody = await deliverWebhook(app, forged.replace('"amount":40000', '"amount":40001'), {
      signature: paystackSignature(forged),
    });

    for (const response of [unsigned, wrongKey, otherBody]) {
      expect(response.status).toBe(401);
      expect(response.body.code).toBe("PAYSTACK_SIGNATURE_INVALID");
    }
    expect((await myPlan(app, ama)).plan).toBe("FREE");
    expect((await paymentOf(app, ama, reference)).status).toBe("PENDING");
  });

  it("processes a duplicate delivery once", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const reference = await startCheckout(app, ama, "STANDARD");
    const event = app.paystack.pay(reference);

    const deliveries = await Promise.all([deliverWebhook(app, event), deliverWebhook(app, event)]);
    await deliverWebhook(app, event).expect(200);

    expect(deliveries.map((response) => response.status)).toEqual([200, 200]);
    expect(await myPlan(app, ama)).toMatchObject({ plan: "STANDARD", endsAt: at(app, 30 * DAY) });
    const history = await app.http.get("/api/v1/billing/payments").set(ama.auth).expect(200);
    expect(history.body.items).toHaveLength(1);
  });

  it("rejects a payment whose amount doesn't match the Payment record", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const reference = await startCheckout(app, ama, "PREMIUM");

    const delivered = await deliverWebhook(app, app.paystack.pay(reference, { amount: 100 }));

    expect(delivered.status).toBe(200);
    expect((await myPlan(app, ama)).plan).toBe("FREE");
    expect(await paymentOf(app, ama, reference)).toMatchObject({
      status: "FAILED",
      failureReason:
        "Paystack reported GH₵1.00 instead of GH₵400.00, so no Plan was applied. Contact support for a refund.",
      paidAt: null,
    });
    expect(app.logs.lines).toContainEqual(
      expect.objectContaining({ msg: "Paystack payment did not match its Payment record", reference }),
    );
  });

  it("rejects a payment in another currency", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const reference = await startCheckout(app, ama, "STANDARD");

    await deliverWebhook(app, app.paystack.pay(reference, { currency: "NGN" })).expect(200);

    expect((await myPlan(app, ama)).plan).toBe("FREE");
    expect((await paymentOf(app, ama, reference)).status).toBe("FAILED");
  });

  it("acknowledges events and references that aren't ours without changing anything", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const reference = await startCheckout(app, ama, "STANDARD");

    await deliverWebhook(app, { event: "transfer.success", data: { reference } }).expect(200);
    const stranger = { ...app.paystack.pay(reference), data: { ...app.paystack.pay(reference).data, reference: "someone-else" } };
    await deliverWebhook(app, stranger).expect(200);

    expect((await paymentOf(app, ama, reference)).status).toBe("PENDING");
    expect((await myPlan(app, ama)).plan).toBe("FREE");
  });

  it("lets the Seller list a second Auction as soon as the upgrade is paid", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    await createAuction(app, { seller: ama });
    await expect(createAuction(app, { seller: ama })).rejects.toThrow(/PLAN_LIMIT_REACHED/);

    await buyPlan(app, ama, "STANDARD");

    await createAuction(app, { seller: ama });
    expect(await app.http.get("/api/v1/me/plan").set(ama.auth).expect(200)).toMatchObject({
      body: { plan: "STANDARD", auctionLimit: 5, auctionsInUse: 2 },
    });
  });
});

describe("renewal and upgrade", () => {
  it("extends from the current end when renewing early", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    await buyPlan(app, ama, "STANDARD");
    const firstEnd = at(app, 30 * DAY);
    app.clock.advanceBy(20 * DAY);
    const fresh = await logInAs(app, ama.user);

    const reference = await buyPlan(app, fresh, "STANDARD");

    expect(await myPlan(app, fresh)).toMatchObject({ plan: "STANDARD", endsAt: at(app, 40 * DAY) });
    expect(await paymentOf(app, fresh, reference)).toMatchObject({
      periodStartsAt: firstEnd,
      periodEndsAt: at(app, 40 * DAY),
    });
  });

  it("starts a new 30 days at once, with no proration, when upgrading", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    await buyPlan(app, ama, "STANDARD");
    app.clock.advanceBy(10 * DAY);
    const fresh = await logInAs(app, ama.user);

    const reference = await buyPlan(app, fresh, "PREMIUM");

    expect(await myPlan(app, fresh)).toMatchObject({ plan: "PREMIUM", endsAt: at(app, 30 * DAY) });
    expect(await paymentOf(app, fresh, reference)).toMatchObject({ amount: 40_000, periodStartsAt: at(app, 0) });
  });

  it("starts from now when buying again after the Plan lapsed", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    await buyPlan(app, ama, "PREMIUM");
    app.clock.advanceBy(45 * DAY);
    const fresh = await logInAs(app, ama.user);
    expect((await myPlan(app, fresh)).plan).toBe("FREE");

    await buyPlan(app, fresh, "STANDARD");

    expect(await myPlan(app, fresh)).toMatchObject({ plan: "STANDARD", endsAt: at(app, 30 * DAY) });
  });

  it("adds a lower Plan's days to the running higher Plan if one is paid anyway", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const standard = await startCheckout(app, ama, "STANDARD");
    await buyPlan(app, ama, "PREMIUM");

    await deliverWebhook(app, app.paystack.pay(standard)).expect(200);

    expect(await myPlan(app, ama)).toMatchObject({ plan: "PREMIUM", endsAt: at(app, 60 * DAY) });
  });
});

describe("callback status and the verify fallback", () => {
  it("applies the Plan from the server's own check with Paystack when the webhook is late, once", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const reference = await startCheckout(app, ama, "PREMIUM");
    const event = app.paystack.pay(reference);
    expect((await paymentOf(app, ama, reference)).status).toBe("PENDING");

    const verified = await app.http.post(`/api/v1/billing/payments/${reference}/verify`).set(ama.auth);
    await deliverWebhook(app, event).expect(200);

    expect(verified.status).toBe(200);
    expect(verified.body).toMatchObject({ reference, status: "SUCCEEDED", periodEndsAt: at(app, 30 * DAY) });
    expect(await myPlan(app, ama)).toMatchObject({ plan: "PREMIUM", endsAt: at(app, 30 * DAY) });
  });

  it("leaves an unpaid Payment pending, and fails a declined one", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const reference = await startCheckout(app, ama, "STANDARD");

    const unpaid = await app.http.post(`/api/v1/billing/payments/${reference}/verify`).set(ama.auth).expect(200);
    app.paystack.decline(reference);
    const declined = await app.http.post(`/api/v1/billing/payments/${reference}/verify`).set(ama.auth).expect(200);

    expect(unpaid.body.status).toBe("PENDING");
    expect(declined.body).toMatchObject({ status: "FAILED", failureReason: "Paystack declined the payment." });
    expect((await myPlan(app, ama)).plan).toBe("FREE");
  });

  it("settles a declined Payment once the payer retries on the same checkout and Paystack confirms it, once", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const reference = await startCheckout(app, ama, "STANDARD");
    app.paystack.decline(reference);
    await app.http.post(`/api/v1/billing/payments/${reference}/verify`).set(ama.auth).expect(200);

    const event = app.paystack.pay(reference);
    await deliverWebhook(app, event).expect(200);
    await deliverWebhook(app, event).expect(200);

    expect(await paymentOf(app, ama, reference)).toMatchObject({
      status: "SUCCEEDED",
      failureReason: null,
      periodEndsAt: at(app, 30 * DAY),
    });
    expect(await myPlan(app, ama)).toMatchObject({ plan: "STANDARD", endsAt: at(app, 30 * DAY) });
  });

  it("verifies a declined Payment again after the payer retried it", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const reference = await startCheckout(app, ama, "STANDARD");
    app.paystack.decline(reference);
    await app.http.post(`/api/v1/billing/payments/${reference}/verify`).set(ama.auth).expect(200);
    app.paystack.pay(reference);

    const verified = await app.http.post(`/api/v1/billing/payments/${reference}/verify`).set(ama.auth).expect(200);

    expect(verified.body).toMatchObject({ status: "SUCCEEDED", failureReason: null });
    expect((await myPlan(app, ama)).plan).toBe("STANDARD");
  });

  it("checks the amount on the verify path too", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const reference = await startCheckout(app, ama, "STANDARD");
    app.paystack.pay(reference, { amount: 1_500 });

    const verified = await app.http.post(`/api/v1/billing/payments/${reference}/verify`).set(ama.auth).expect(200);

    expect(verified.body.status).toBe("FAILED");
    expect((await myPlan(app, ama)).plan).toBe("FREE");
  });

  it("answers 502 when Paystack can't be asked", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const reference = await startCheckout(app, ama, "STANDARD");
    app.paystack.failNext();

    const response = await app.http.post(`/api/v1/billing/payments/${reference}/verify`).set(ama.auth);

    expect(response.status).toBe(502);
    expect(response.body.code).toBe("PAYMENT_PROVIDER_UNAVAILABLE");
  });

  it("shows a Payment only to the user who made it", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const kofi = await signIn(app);
    const reference = await startCheckout(app, ama, "STANDARD");

    for (const response of [
      await app.http.get(`/api/v1/billing/payments/${reference}`).set(kofi.auth),
      await app.http.post(`/api/v1/billing/payments/${reference}/verify`).set(kofi.auth),
      await app.http.get("/api/v1/billing/payments/no-such-reference").set(ama.auth),
    ]) {
      expect(response.status).toBe(404);
      expect(response.body.code).toBe("PAYMENT_NOT_FOUND");
    }
    expect((await app.http.get("/api/v1/billing/payments").set(kofi.auth).expect(200)).body.items).toEqual([]);
  });

  it("lists the payment history newest first", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const first = await buyPlan(app, ama, "STANDARD");
    app.clock.advanceBy(HOUR);
    const fresh = await logInAs(app, ama.user);
    const second = await startCheckout(app, fresh, "PREMIUM");

    const history = await app.http.get("/api/v1/billing/payments").set(fresh.auth).expect(200);

    expect(history.body.items.map((item: { reference: string; status: string }) => [item.reference, item.status])).toEqual([
      [second, "PENDING"],
      [first, "SUCCEEDED"],
    ]);
  });
});

describe("expiry reminder and lapse notice", () => {
  const notificationsOf = async (app: TestApp, user: Party) =>
    (await app.http.get("/api/v1/notifications").set((await logInAs(app, user.user)).auth).expect(200)).body.items as Array<{
      type: string;
      title: string;
      body: string;
      link: string;
    }>;

  it("reminds the Seller 3 days before the Plan ends, then tells them when it has lapsed", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    await buyPlan(app, ama, "STANDARD");

    app.clock.advanceBy(27 * DAY - HOUR);
    await app.jobs.runDue();
    expect(await notificationsOf(app, ama)).toEqual([]);

    app.clock.advanceBy(HOUR);
    await app.jobs.runDue();
    expect(await notificationsOf(app, ama)).toEqual([
      expect.objectContaining({
        type: "PLAN_EXPIRING",
        title: "Your Standard Plan ends on 31 January 2026 at 09:00",
        body:
          "Renew it to keep listing up to 5 Auctions at a time. Renewing early adds the new days to the current end " +
          "date, so you lose nothing.",
        link: "/billing",
      }),
    ]);
    expect(app.outbox.sent.filter((email) => email.to === ama.user.email).map((email) => email.subject)).toContain(
      "Your Standard Plan ends on 31 January 2026 at 09:00",
    );

    app.clock.advanceBy(3 * DAY);
    await app.jobs.runDue();
    expect((await notificationsOf(app, ama))[0]).toEqual(
      expect.objectContaining({
        type: "PLAN_LAPSED",
        title: "Your Standard Plan has ended",
        body:
          "You're back on the Free Plan: 1 Scheduled or Active Auction at a time. Auctions already running continue " +
          "to their end. Buy a Plan again to list more.",
        link: "/billing",
      }),
    );
  });

  it("sends nothing for the old end date after a renewal, only for the new one", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    await buyPlan(app, ama, "STANDARD");
    app.clock.advanceBy(10 * DAY);
    await buyPlan(app, await logInAs(app, ama.user), "STANDARD");

    app.clock.advanceBy(25 * DAY);
    await app.jobs.runDue();
    expect(await notificationsOf(app, ama)).toEqual([]);

    app.clock.advanceBy(23 * DAY);
    await app.jobs.runDue();
    expect((await notificationsOf(app, ama)).map((item) => item.title)).toEqual([
      "Your Standard Plan ends on 2 March 2026 at 09:00",
    ]);
  });

  it("catches up on reminders and lapse notices whose jobs were lost, once each", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const kofi = await signIn(app);
    await givenSubscription(app, ama.user, "PREMIUM", { endsAt: new Date(app.clock.now().getTime() + 2 * DAY) });
    await givenSubscription(app, kofi.user, "STANDARD", {
      startsAt: new Date(app.clock.now().getTime() - 30 * DAY),
      endsAt: new Date(app.clock.now().getTime() - HOUR),
    });

    await app.jobs.runScheduled();
    await app.jobs.runScheduled();
    await app.jobs.runDue();

    expect((await notificationsOf(app, ama)).map((item) => item.type)).toEqual(["PLAN_EXPIRING"]);
    expect((await notificationsOf(app, kofi)).map((item) => item.type)).toEqual(["PLAN_LAPSED"]);
  });
});

describe("the fake Paystack checkout page (tests, Playwright, local development)", () => {
  it("pays through the page: Paystack's signed webhook applies the Plan and the browser returns to the callback", async () => {
    const app = createTestApp({ env: { WEB_APP_URL: "https://cardealer.example" } });
    const ama = await signIn(app);
    const { authorizationUrl, reference } = (await checkout(app, ama, "STANDARD").expect(201)).body as {
      authorizationUrl: string;
      reference: string;
    };
    const path = new URL(authorizationUrl).pathname;

    const page = await app.http.get(path).expect(200);
    const paid = await app.http.post(path).type("form").send({ outcome: "pay" });

    expect(page.text).toContain("Pay GH₵150.00");
    expect(paid.status).toBe(303);
    expect(paid.headers.location).toBe(
      `https://cardealer.example/billing/callback?trxref=${reference}&reference=${reference}`,
    );
    expect((await myPlan(app, ama)).plan).toBe("STANDARD");
  });

  it("declines through the page: nothing is applied and the verify call fails the Payment", async () => {
    const app = createTestApp();
    const ama = await signIn(app);
    const { authorizationUrl, reference } = (await checkout(app, ama, "PREMIUM").expect(201)).body as {
      authorizationUrl: string;
      reference: string;
    };

    await app.http.post(new URL(authorizationUrl).pathname).type("form").send({ outcome: "decline" }).expect(303);

    const verified = await app.http.post(`/api/v1/billing/payments/${reference}/verify`).set(ama.auth).expect(200);
    expect(verified.body.status).toBe("FAILED");
    expect((await myPlan(app, ama)).plan).toBe("FREE");
  });

  it("answers an unknown checkout in the API's error shape", async () => {
    const app = createTestApp();
    const path = "/api/v1/__fake-paystack__/checkout/no-such-reference";

    for (const response of [await app.http.get(path), await app.http.post(path).type("form").send({ outcome: "pay" })]) {
      expect(response.status).toBe(404);
      expect(response.body).toEqual({ message: expect.any(String), code: "NOT_FOUND" });
    }
  });
});
