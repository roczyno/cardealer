import { describe, expect, it } from "vitest";
import { createTestApp } from "./support/test-app.ts";

describe("test-only email inbox", () => {
  it("returns the last email sent to an address, for end-to-end tests", async () => {
    const { http } = createTestApp();
    await http
      .post("/api/v1/auth/register")
      .send({ firstName: "Ama", lastName: "Mensah", email: "ama@example.com", password: "correct horse battery" });

    const response = await http.get("/api/v1/__test__/emails/last").query({ to: "AMA@example.com" });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ to: "ama@example.com", subject: "Verify your email for CarDealer" });
    expect(response.body.text).toContain("/verify-email?token=");
  });

  it("answers 404 when nothing was sent to the address", async () => {
    const { http } = createTestApp();

    const response = await http.get("/api/v1/__test__/emails/last").query({ to: "nobody@example.com" });

    expect(response.status).toBe(404);
    expect(response.body.code).toBe("NOT_FOUND");
  });
});
