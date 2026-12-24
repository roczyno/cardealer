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
  /** Put the new Seller on this paid Plan first (bought through the faked checkout; default: Free). */
  plan?: "STANDARD" | "PREMIUM";
  /** A Buy Now Price in pesewas (default: none). */
  buyNowPrice?: number;
  /** Request fields to replace (`vehicle` is merged into the default Vehicle). */
  input?: AuctionInput;
}

export type AuctionInput = Record<string, unknown> & { vehicle?: Record<string, unknown> };

/** Logs a user in through the API and returns their access token. */
export async function accessTokenFor(request: APIRequestContext, user: { email: string; password: string }): Promise<string> {
  const login = await request.post("/api/v1/auth/login", { data: user });
  expect(login.ok()).toBe(true);
  return ((await login.json()) as { accessToken: string }).accessToken;
}

/**
 * Buys a paid Plan for the user the way the browser does, minus the clicks: checkout, then "Pay" on the
 * fake Paystack page (which delivers Paystack's signed webhook). E.g. so they can have many Auctions open.
 */
export async function subscribe(request: APIRequestContext, accessToken: string, plan: "STANDARD" | "PREMIUM") {
  const started = await request.post("/api/v1/billing/checkout", {
    headers: { Authorization: `Bearer ${accessToken}` },
    data: { plan },
  });
  expect(started.status(), await started.text()).toBe(201);
  const { authorizationUrl } = (await started.json()) as { authorizationUrl: string };
  const paid = await request.post(authorizationUrl, { form: { outcome: "pay" }, maxRedirects: 0 });
  expect(paid.status(), await paid.text()).toBe(303);
}

/** Creates an Active Auction (ending in 24 hours unless `input` says otherwise) as the user with this token. */
export async function createAuctionAs(request: APIRequestContext, accessToken: string, title: string, input: AuctionInput = {}) {
  const { vehicle, ...rest } = input;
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
        ...vehicle,
      },
      location: { region: "ASHANTI", city: "Kumasi" },
      photoIds: [await uploadPhoto(request, accessToken)],
      startingBid: 5_000_000,
      endsAt: new Date(Date.now() + 24 * HOUR).toISOString(),
      ...rest,
    },
  });
  expect(created.status(), await created.text()).toBe(201);
  return (await created.json()) as { id: string; title: string };
}

/**
 * Lists an Active Auction through the API as a new Verified User (a Free Seller may have one open at a
 * time). Returns the Auction and its Seller (credentials and access token).
 */
export async function listAuction(request: APIRequestContext, title: string, endsInMs = 24 * HOUR, options: ListAuctionOptions = {}) {
  const seller = await createVerifiedUser(request, "seller");
  const accessToken = await accessTokenFor(request, seller);
  if (options.plan) await subscribe(request, accessToken, options.plan);
  const auction = await createAuctionAs(request, accessToken, title, {
    endsAt: new Date(Date.now() + endsInMs).toISOString(),
    ...(options.buyNowPrice ? { buyNowPrice: options.buyNowPrice } : {}),
    ...options.input,
  });
  return { ...auction, seller: { ...seller, accessToken } };
}
