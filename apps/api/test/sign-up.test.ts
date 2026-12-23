import { describe, expect, it } from "vitest";
import type { OutgoingEmail } from "../src/ports/email-sender.ts";
import { createTestApp } from "./support/test-app.ts";


const ama = { firstName: "Ama", lastName: "Mensah", email: "ama@example.com", password: "correct horse battery" };

/** The verification link in an email, and the token it carries. */
function verificationLink(email: OutgoingEmail | undefined) {
  const url = email?.text.match(/https?:\/\/\S+\/verify-email\?token=[\w-]+/)?.[0];
  if (!url) throw new Error(`No verification link in email: ${email?.text ?? "(no email)"}`);
  return { url, token: new URL(url).searchParams.get("token") ?? "" };
}

describe("sign up", () => {
  it("creates an account and emails a verification link that makes the user verified", async () => {
    const { http, outbox } = createTestApp();

    const response = await http.post("/api/v1/auth/register").send(ama);

    expect(response.status).toBe(202);
    expect(response.body).toEqual({ message: expect.any(String) });
    const email = outbox.lastTo("ama@example.com");
    expect(email?.subject).toMatch(/verify/i);
    const link = verificationLink(email);
    expect(link.url.startsWith("http://localhost:5173/verify-email?token=")).toBe(true);

    const verified = await http.post("/api/v1/auth/verify-email").send({ token: link.token });

    expect(verified.status).toBe(200);
    expect(verified.body).toEqual({ status: "verified", email: "ama@example.com" });
  });
});
