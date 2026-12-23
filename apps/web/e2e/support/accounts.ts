import { expect, type APIRequestContext } from "@playwright/test";

export const PASSWORD = "correct horse battery";

export const uniqueEmail = (name: string) => `${name}.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.com`;

/** The verification link in the last email sent to `address` (read from the test-only outbox endpoint). */
export async function lastVerificationLink(request: APIRequestContext, address: string): Promise<string> {
  const response = await request.get("/api/v1/__test__/emails/last", { params: { to: address } });
  expect(response.ok()).toBe(true);
  const { text } = (await response.json()) as { text: string };
  const link = text.match(/https?:\/\/\S+\/verify-email\?token=[\w-]+/)?.[0];
  if (!link) throw new Error(`No verification link in: ${text}`);
  return link;
}

/** Signs up and verifies a new user through the API (for journeys that start signed out with an account). */
export async function createVerifiedUser(request: APIRequestContext, name = "ama") {
  const email = uniqueEmail(name);
  const registered = await request.post("/api/v1/auth/register", {
    data: { firstName: "Ama", lastName: "Mensah", email, password: PASSWORD },
  });
  expect(registered.status()).toBe(202);
  const token = new URL(await lastVerificationLink(request, email)).searchParams.get("token");
  expect((await request.post("/api/v1/auth/verify-email", { data: { token } })).ok()).toBe(true);
  return { email, password: PASSWORD };
}
