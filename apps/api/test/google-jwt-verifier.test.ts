import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTPayload } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { ControllableClock } from "../src/adapters/clock/controllable-clock.ts";
import { GoogleJwtVerifier } from "../src/adapters/google/google-jwt-verifier.ts";

// The real Google adapter talks to the outside world (Google's signing keys), so it is checked against a
// stand-in key set: tokens signed the way Google signs them, with one claim wrong at a time.

const CLIENT_ID = "123-abc.apps.googleusercontent.com";
const NOW = new Date("2026-01-01T09:00:00.000Z");
const nowSeconds = NOW.getTime() / 1000;

let googleKey: CryptoKey;
let strangerKey: CryptoKey;
let verifier: GoogleJwtVerifier;
const clock = new ControllableClock(NOW);

beforeAll(async () => {
  const google = await generateKeyPair("RS256");
  const stranger = await generateKeyPair("RS256");
  googleKey = google.privateKey;
  strangerKey = stranger.privateKey;
  const jwk = { ...(await exportJWK(google.publicKey)), kid: "google-key-1", alg: "RS256", use: "sig" };
  verifier = new GoogleJwtVerifier({ clientId: CLIENT_ID, clock, keys: createLocalJWKSet({ keys: [jwk] }) });
});

const validClaims = {
  iss: "https://accounts.google.com",
  aud: CLIENT_ID,
  sub: "110169484474386276334",
  email: "Efua.Owusu@gmail.com",
  email_verified: true,
  given_name: "Efua",
  family_name: "Owusu",
  iat: nowSeconds - 60,
  exp: nowSeconds + 3540,
};

function googleToken(claims: JWTPayload = validClaims, key: CryptoKey = googleKey) {
  return new SignJWT(claims).setProtectedHeader({ alg: "RS256", kid: "google-key-1", typ: "JWT" }).sign(key);
}

describe("Google ID-token verifier", () => {
  it("accepts a current token Google issued for our client id", async () => {
    expect(await verifier.verify(await googleToken())).toEqual({
      subject: "110169484474386276334",
      email: "efua.owusu@gmail.com",
      emailVerified: true,
      givenName: "Efua",
      familyName: "Owusu",
    });
    expect(await verifier.verify(await googleToken({ ...validClaims, iss: "accounts.google.com" }))).toBeDefined();
  });

  it("reports an unverified email as unverified", async () => {
    const identity = await verifier.verify(await googleToken({ ...validClaims, email_verified: false }));
    expect(identity?.emailVerified).toBe(false);
  });

  it("refuses a token issued for another app (audience)", async () => {
    expect(await verifier.verify(await googleToken({ ...validClaims, aud: "someone-elses-app.apps.googleusercontent.com" }))).toBeUndefined();
  });

  it("refuses a token not issued by Google (issuer)", async () => {
    expect(await verifier.verify(await googleToken({ ...validClaims, iss: "https://evil.example.com" }))).toBeUndefined();
  });

  it("refuses an expired token, by the injected clock", async () => {
    const token = await googleToken();
    clock.set(new Date((validClaims.exp + 1) * 1000));
    try {
      expect(await verifier.verify(token)).toBeUndefined();
    } finally {
      clock.set(NOW);
    }
  });

  it("refuses a token not signed with Google's keys, and anything that is not a token", async () => {
    expect(await verifier.verify(await googleToken(validClaims, strangerKey))).toBeUndefined();
    expect(await verifier.verify("not-a-token")).toBeUndefined();
  });

  it("refuses a token without the email sign-in needs", async () => {
    const { email: _email, ...withoutEmail } = validClaims;
    expect(await verifier.verify(await googleToken(withoutEmail))).toBeUndefined();
  });
});
