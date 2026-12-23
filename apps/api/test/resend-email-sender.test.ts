import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { ResendEmailSender } from "../src/adapters/email/resend-email-sender.ts";

// The Resend adapter talks to the outside world, so it is checked against a stand-in Resend API.

interface Received {
  method?: string;
  url?: string;
  headers: IncomingHttpHeaders;
  body: unknown;
}

let server: Server | undefined;
afterEach(() => server?.close());

async function fakeResend(status: number, reply: unknown) {
  const received: Received[] = [];
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk: Buffer) => (raw += chunk.toString()));
    req.on("end", () => {
      received.push({ method: req.method, url: req.url, headers: req.headers, body: JSON.parse(raw) });
      res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(reply));
    });
  });
  await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { baseUrl: `http://127.0.0.1:${port}`, received };
}

describe("Resend email sender", () => {
  it("posts the email to Resend with the API key and sender", async () => {
    const resend = await fakeResend(200, { id: "email-1" });
    const sender = new ResendEmailSender({ apiKey: "re_test_key", from: "CarDealer <no-reply@example.com>", baseUrl: resend.baseUrl });

    await sender.send({ to: "ama@example.com", subject: "Hello", text: "Plain", html: "<p>Html</p>" });

    expect(resend.received).toEqual([
      expect.objectContaining({
        method: "POST",
        url: "/emails",
        headers: expect.objectContaining({ authorization: "Bearer re_test_key" }),
        body: {
          from: "CarDealer <no-reply@example.com>",
          to: ["ama@example.com"],
          subject: "Hello",
          text: "Plain",
          html: "<p>Html</p>",
        },
      }),
    ]);
  });

  it("fails when Resend rejects the email", async () => {
    const resend = await fakeResend(422, { name: "validation_error", message: "Invalid `to` field." });
    const sender = new ResendEmailSender({ apiKey: "re_test_key", from: "x@example.com", baseUrl: resend.baseUrl });

    await expect(sender.send({ to: "bad", subject: "s", text: "t" })).rejects.toThrow(/422.*Invalid `to` field/);
  });
});
