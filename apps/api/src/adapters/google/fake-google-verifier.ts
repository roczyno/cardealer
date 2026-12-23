import type { GoogleIdentity, GoogleIdTokenVerifier } from "../../ports/google-id-token-verifier.ts";
import { identityFromClaims } from "./google-claims.ts";

/** The claims a fake token carries, named as in a real Google ID token. */
export interface FakeGoogleClaims {
  sub: string;
  email: string;
  email_verified: boolean;
  given_name?: string;
  family_name?: string;
}

const PREFIX = "fake-google.";

/**
 * A token the fake verifier accepts: the claims, unsigned. Tests (and Playwright, which builds the
 * same format) use it to sign in as any Google account.
 */
export function fakeGoogleIdToken(claims: FakeGoogleClaims): string {
  return PREFIX + Buffer.from(JSON.stringify(claims)).toString("base64url");
}

/**
 * Stands in for Google in tests: accepts tokens made by `fakeGoogleIdToken` and nothing else.
 * (Signature, audience, issuer and expiry are the real adapter's job, checked in its own test.)
 */
export class FakeGoogleIdTokenVerifier implements GoogleIdTokenVerifier {
  async verify(idToken: string): Promise<GoogleIdentity | undefined> {
    if (!idToken.startsWith(PREFIX)) return undefined;
    try {
      return identityFromClaims(JSON.parse(Buffer.from(idToken.slice(PREFIX.length), "base64url").toString()));
    } catch {
      return undefined;
    }
  }
}
