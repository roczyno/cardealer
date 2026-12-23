import { expect, test, type APIRequestContext, type WebSocketRoute } from "@playwright/test";
import { createVerifiedUser } from "./support/accounts";
import { listAuction } from "./support/auctions";

/** A new Verified User's access token, to bid through the API as "someone else". */
async function bidderToken(request: APIRequestContext): Promise<string> {
  const bidder = await createVerifiedUser(request, "bidder");
  const login = await request.post("/api/v1/auth/login", { data: bidder });
  expect(login.ok()).toBe(true);
  return ((await login.json()) as { accessToken: string }).accessToken;
}

async function placeBid(request: APIRequestContext, auctionId: string, token: string, amount: number) {
  const response = await request.post(`/api/v1/auctions/${auctionId}/bids`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { amount },
  });
  expect(response.status(), await response.text()).toBe(201);
}

test("the Auction page shows new Bids live, and catches up after the connection drops", async ({ page, request }) => {
  // Lets the test cut the page's real-time connection (WebSocket and long-polling) and restore it.
  let online = true;
  const sockets: WebSocketRoute[] = [];
  await page.routeWebSocket(/\/socket\.io\//, (ws) => {
    if (!online) return void ws.close();
    ws.connectToServer();
    sockets.push(ws);
  });
  await page.route(/\/socket\.io\//, (route) => (online ? route.continue() : route.abort()));

  const auction = await listAuction(request, `Corolla live bidding ${Date.now()}`);
  await page.goto(`/auctions/${auction.id}`);
  await expect(page.getByRole("heading", { name: auction.title })).toBeVisible();
  await expect(page.getByText("No Bids yet.")).toBeVisible();
  await expect(page.getByRole("status", { name: "Live updates" })).toHaveText("Live");

  await placeBid(request, auction.id, await bidderToken(request), 5_000_000);

  const panel = page.getByRole("region", { name: "Bid panel" });
  await expect(panel.getByLabel("Current Bid")).toHaveText("GH₵50,000");
  await expect(panel).toContainText("1 Bid");
  await expect(panel).toContainText("GH₵50,100");
  await expect(page.getByRole("list", { name: "Bid history" }).getByRole("listitem")).toHaveCount(1);

  // The connection drops; a Bid is placed meanwhile; once back, the page catches up without a reload.
  online = false;
  for (const ws of sockets.splice(0)) await ws.close();
  await expect(page.getByRole("status", { name: "Live updates" })).toHaveText("Reconnecting…");
  await placeBid(request, auction.id, await bidderToken(request), 6_000_000);
  online = true;

  await expect(page.getByRole("status", { name: "Live updates" })).toHaveText("Live", { timeout: 15_000 });
  await expect(panel.getByLabel("Current Bid")).toHaveText("GH₵60,000");
  await expect(panel).toContainText("2 Bids");
  await expect(page.getByRole("list", { name: "Bid history" }).getByRole("listitem")).toHaveCount(2);
});
