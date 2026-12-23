import { expect, type APIRequestContext } from "@playwright/test";
import { createVerifiedUser } from "./accounts";

const HOUR = 60 * 60 * 1000;
/** A 1x1 PNG. */
const PHOTO = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

/** Uploads a photo as the browser does (presigned URL, then PUT) and returns its id. */
export async function uploadPhoto(request: APIRequestContext, accessToken: string): Promise<string> {
  const issued = await request.post("/api/v1/photo-uploads", {
    headers: { Authorization: `Bearer ${accessToken}` },
    data: { contentType: "image/png", size: PHOTO.length },
  });
  expect(issued.status(), await issued.text()).toBe(201);
  const upload = (await issued.json()) as { id: string; uploadUrl: string; headers: Record<string, string> };
  const put = await request.put(upload.uploadUrl, { headers: upload.headers, data: PHOTO });
  expect(put.status()).toBe(200);
  return upload.id;
}

export interface ListAuctionOptions {
  /** Put the new Seller on this paid Plan first (through the test-only route; default: Free). */
  plan?: "STANDARD" | "PREMIUM";
  /** A Buy Now Price in pesewas (default: none). */
  buyNowPrice?: number;
}

/**
 * Lists an Active Auction through the API as a new Verified User (a Free Seller may have one open at a
 * time). Returns the Auction and its Seller (credentials and access token).
 */
export async function listAuction(request: APIRequestContext, title: string, endsInMs = 24 * HOUR, options: ListAuctionOptions = {}) {
  const seller = await createVerifiedUser(request, "seller");
  const login = await request.post("/api/v1/auth/login", { data: seller });
  expect(login.ok()).toBe(true);
  const { accessToken } = (await login.json()) as { accessToken: string };
  if (options.plan) {
    const subscribed = await request.post("/api/v1/__test__/me/subscription", {
      headers: { Authorization: `Bearer ${accessToken}` },
      data: { plan: options.plan },
    });
    expect(subscribed.status(), await subscribed.text()).toBe(204);
  }
  const created = await request.post("/api/v1/auctions", {
    headers: { Authorization: `Bearer ${accessToken}` },
    data: {
      title,
      vehicle: {
        make: "Toyota",
        model: "Corolla",
        year: 2018,
        mileageKm: 84_000,
        engineSizeCc: 1800,
        colour: "Silver",
        transmission: "AUTOMATIC",
        fuelType: "PETROL",
        bodyType: "SEDAN",
        description: "Well maintained, full service history, new tyres last year.",
      },
      location: { region: "ASHANTI", city: "Kumasi" },
      photoIds: [await uploadPhoto(request, accessToken)],
      startingBid: 5_000_000,
      ...(options.buyNowPrice ? { buyNowPrice: options.buyNowPrice } : {}),
      endsAt: new Date(Date.now() + endsInMs).toISOString(),
    },
  });
  expect(created.status(), await created.text()).toBe(201);
  return { ...((await created.json()) as { id: string; title: string }), seller: { ...seller, accessToken } };
}
