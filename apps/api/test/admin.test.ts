import { randomUUID } from "node:crypto";
import type { Test } from "supertest";
import { describe, expect, it } from "vitest";
import { createAuction } from "./support/auctions.ts";
import { signIn } from "./support/sessions.ts";
import { createTestApp } from "./support/test-app.ts";

type Operation = { requestBody?: unknown };

describe("admin authorisation", () => {
  it("every documented admin route is 403 for a USER and 401 for nobody", async () => {
    const app = createTestApp();
    const user = await signIn(app);
    const { body: document } = await app.http.get("/api/v1/openapi.json").expect(200);

    const routes = Object.entries(document.paths as Record<string, Record<string, Operation>>)
      .filter(([path]) => path.startsWith("/api/v1/admin/"))
      .flatMap(([path, operations]) => Object.keys(operations).map((method) => ({ method, path: path.replace("{id}", randomUUID()) })));
    expect(routes.length).toBeGreaterThanOrEqual(9);

    for (const { method, path } of routes) {
      const http = app.http as unknown as Record<string, (url: string) => Test>;
      const call = () => {
        const request = http[method];
        if (!request) throw new Error(`No supertest method ${method}`);
        return request.call(app.http, path);
      };
      const asUser = await call().set(user.auth).send({ reason: "x", note: "x" });
      expect({ method, path, status: asUser.status, code: asUser.body.code }).toEqual({ method, path, status: 403, code: "FORBIDDEN" });
      expect((await call().send({})).status).toBe(401);
    }
    // Undocumented admin paths are refused the same way.
    await app.http.get("/api/v1/admin/anything").set(user.auth).expect(403);
  });
});

describe("admin screens", () => {
  it("searches users by email or name, and filters the suspended", async () => {
    const app = createTestApp();
    const admin = await signIn(app, { role: "ADMIN", email: "boss@example.com", firstName: "Ada", lastName: "Boss" });
    const ama = await signIn(app, { firstName: "Ama", lastName: "Mensah", email: "ama@example.com" });
    await signIn(app, { firstName: "Kofi", lastName: "Boateng", email: "kofi@example.com" });

    const search = async (query: string) =>
      (await app.http.get(`/api/v1/admin/users${query}`).set(admin.auth).expect(200)).body.items.map(
        (item: { email: string }) => item.email,
      );
    expect(await search("?q=ama%40")).toEqual(["ama@example.com"]);
    expect(await search("?q=boateng")).toEqual(["kofi@example.com"]);
    expect(await search("?q=Ama%20Mensah")).toEqual(["ama@example.com"]);
    expect(await search("?suspended=true")).toEqual([]);

    await app.http.post(`/api/v1/admin/users/${ama.user.id}/suspend`).set(admin.auth).send({ reason: "Spam." }).expect(200);
    expect(await search("?suspended=true")).toEqual(["ama@example.com"]);

    const { body: detail } = await app.http.get(`/api/v1/admin/users/${ama.user.id}`).set(admin.auth).expect(200);
    expect(detail).toMatchObject({ name: "Ama Mensah", email: "ama@example.com", isAdmin: false, suspensionReason: "Spam." });
    await app.http.get(`/api/v1/admin/users/${randomUUID()}`).set(admin.auth).expect(404);
  });

  it("lists Auctions for moderation, Removed and reported ones included", async () => {
    const app = createTestApp();
    const admin = await signIn(app, { role: "ADMIN" });
    const reporter = await signIn(app);
    const { auction: kept } = await createAuction(app, { input: { title: "2019 Kia Rio" } });
    const { auction: reported } = await createAuction(app, { input: { title: "2012 Nissan Almera" } });
    const { auction: removed } = await createAuction(app, { input: { title: "2010 Opel Astra" } });
    await app.http
      .post(`/api/v1/auctions/${reported.id}/reports`)
      .set(reporter.auth)
      .send({ category: "OTHER", details: "Odd." })
      .expect(201);
    await app.http.post(`/api/v1/admin/auctions/${removed.id}/remove`).set(admin.auth).send({ reason: "Fake." }).expect(200);

    const list = async (query = "") =>
      (await app.http.get(`/api/v1/admin/auctions${query}`).set(admin.auth).expect(200)).body.items.map(
        (item: { id: string }) => item.id,
      );
    expect(await list()).toEqual([removed.id, reported.id, kept.id]);
    expect(await list("?status=REMOVED")).toEqual([removed.id]);
    expect(await list("?reported=true")).toEqual([reported.id]);
    expect(await list("?q=almera")).toEqual([reported.id]);
  });

  it("the audit log is newest first and filters by action and target", async () => {
    const app = createTestApp();
    const admin = await signIn(app, { role: "ADMIN" });
    const ama = await signIn(app);
    await app.http.post(`/api/v1/admin/users/${ama.user.id}/suspend`).set(admin.auth).send({ reason: "Spam." }).expect(200);
    app.clock.advanceBy(1000);
    await app.http.post(`/api/v1/admin/users/${ama.user.id}/unsuspend`).set(admin.auth).expect(200);

    const log = async (query = "") =>
      (await app.http.get(`/api/v1/admin/audit-log${query}`).set(admin.auth).expect(200)).body.items.map(
        (item: { action: string }) => item.action,
      );
    expect(await log()).toEqual(["USER_UNSUSPENDED", "USER_SUSPENDED"]);
    expect(await log("?action=USER_SUSPENDED")).toEqual(["USER_SUSPENDED"]);
    expect(await log(`?targetId=${ama.user.id}`)).toHaveLength(2);
    expect(await log(`?targetId=${randomUUID()}`)).toEqual([]);
  });
});
