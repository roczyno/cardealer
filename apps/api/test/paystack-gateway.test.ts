import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { PaystackGateway } from "../src/adapters/payments/paystack-gateway.ts";
import { PaymentGatewayError } from "../src/ports/payment-gateway.ts";

// The Paystack adapter talks to the outside world, so it is checked against a stand-in Paystack API.

interface Received {
  method?: string;
  url?: string;
  headers: IncomingHttpHeaders;
  body: unknown;
}

let server: Server | undefined;
afterEach(() => server?.close());

async function fakePaystackApi(status: number, reply: unknown) {
  const received: Received[] = [];
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk: Buffer) => (raw += chunk.toString()));
    req.on("end", () => {
      received.push({ method: req.method, url: req.url, headers: req.headers, body: raw ? JSON.parse(raw) : undefined });
      res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(reply));
    });
  });
  await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { baseUrl: `http://127.0.0.1:${port}`, received };
}

describe("Paystack gateway", () => {
  it("initializes a transaction with the secret key and returns the checkout page", async () => {
    const paystack = await fakePaystackApi(200, {
      status: true,
      message: "Authorization URL created",
      data: { authorization_url: "https://checkout.paystack.com/abc123", access_code: "abc123", reference: "cd-1" },
    });
    const gateway = new PaystackGateway({ secretKey: "sk_test_key", baseUrl: paystack.baseUrl });

    const started = await gateway.startTransaction({
      reference: "cd-1",
      email: "ama@example.com",
      amount: 15_000,
      currency: "GHS",
      callbackUrl: "https://cardealer.example/billing/callback",
      metadata: { userId: "u1", plan: "STANDARD" },
    });

    expect(started).toEqual({ authorizationUrl: "https://checkout.paystack.com/abc123" });
    expect(paystack.received).toEqual([
      expect.objectContaining({
        method: "POST",
        url: "/transaction/initialize",
        headers: expect.objectContaining({ authorization: "Bearer sk_test_key" }),
        body: {
          email: "ama@example.com",
          amount: 15_000,
          currency: "GHS",
          reference: "cd-1",
          callback_url: "https://cardealer.example/billing/callback",
          metadata: { userId: "u1", plan: "STANDARD" },
        },
      }),
    ]);
  });

  it("verifies a transaction", async () => {
    const paystack = await fakePaystackApi(200, {
      status: true,
      message: "Verification successful",
      data: {
        reference: "cd-1",
        status: "success",
        amount: 15_000,
        currency: "GHS",
        paid_at: "2026-01-01T09:02:00.000Z",
        channel: "mobile_money",
      },
    });
    const gateway = new PaystackGateway({ secretKey: "sk_test_key", baseUrl: paystack.baseUrl });

    const transaction = await gateway.fetchTransaction("cd-1");

    expect(paystack.received[0]).toMatchObject({ method: "GET", url: "/transaction/verify/cd-1" });
    expect(transaction).toEqual({
      reference: "cd-1",
      status: "success",
      amount: 15_000,
      currency: "GHS",
      paidAt: new Date("2026-01-01T09:02:00.000Z"),
      channel: "mobile_money",
    });
  });

  it("answers null for a reference Paystack doesn't know", async () => {
    const paystack = await fakePaystackApi(400, { status: false, message: "Transaction reference not found" });
    const gateway = new PaystackGateway({ secretKey: "sk_test_key", baseUrl: paystack.baseUrl });

    expect(await gateway.fetchTransaction("nope")).toBeNull();
  });

  it("fails with a gateway error when Paystack refuses or can't be reached", async () => {
    const paystack = await fakePaystackApi(401, { status: false, message: "Invalid key" });
    const refused = new PaystackGateway({ secretKey: "sk_wrong", baseUrl: paystack.baseUrl });
    const unreachable = new PaystackGateway({ secretKey: "sk_test_key", baseUrl: "http://127.0.0.1:9" });
    const input = { reference: "r", email: "a@b.c", amount: 1, currency: "GHS", callbackUrl: "https://x.y", metadata: {} };

    await expect(refused.startTransaction(input)).rejects.toThrow(/401 Invalid key/);
    await expect(unreachable.fetchTransaction("r")).rejects.toBeInstanceOf(PaymentGatewayError);
  });
});
