import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from "jose";
import type { Clock } from "../../ports/clock.ts";
import type { GoogleIdentity, GoogleIdTokenVerifier } from "../../ports/google-id-token-verifier.ts";
import { identityFromClaims } from "./google-claims.ts";

/** Google's signing keys (rotated by Google; jose caches them and refetches on an unknown key id). */
export const GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];

/** Failures that mean the token itself is bad. Anything else (e.g. Google's keys unreachable) is our problem. */
const INVALID_TOKEN_ERRORS = [
  errors.JWTClaimValidationFailed,
  errors.JWTExpired,
  errors.JWTInvalid,
  errors.JWSInvalid,
  errors.JWSSignatureVerificationFailed,
  errors.JWKSNoMatchingKey,
  errors.JWKSMultipleMatchingKeys,
  errors.JOSEAlgNotAllowed,
  errors.JOSENotSupported,
];

export interface GoogleJwtVerifierOptions {
  /** Our OAuth client id: the only audience accepted. */
  clientId: string;
  clock: Clock;
  /** Where signing keys come from; defaults to Google's published keys. Tests pass a local key set. */
  keys?: JWTVerifyGetKey;
}

/** Verifies Google ID tokens locally against Google's published keys (no call per sign-in). */
export class GoogleJwtVerifier implements GoogleIdTokenVerifier {
  private readonly clientId: string;
  private readonly clock: Clock;
  private readonly keys: JWTVerifyGetKey;

  constructor(options: GoogleJwtVerifierOptions) {
    this.clientId = options.clientId;
    this.clock = options.clock;
    this.keys = options.keys ?? createRemoteJWKSet(new URL(GOOGLE_JWKS_URL));
  }

  async verify(idToken: string): Promise<GoogleIdentity | undefined> {
    try {
      const { payload } = await jwtVerify(idToken, this.keys, {
        algorithms: ["RS256"],
        audience: this.clientId,
        issuer: GOOGLE_ISSUERS,
        currentDate: this.clock.now(),
        requiredClaims: ["exp", "iat", "sub"],
      });
      return identityFromClaims(payload);
    } catch (error) {
      if (INVALID_TOKEN_ERRORS.some((type) => error instanceof type)) return undefined;
      throw error;
    }
  }
}
