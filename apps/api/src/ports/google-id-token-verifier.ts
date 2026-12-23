/** The Google account an ID token was issued for. */
export interface GoogleIdentity {
  /** Google's stable account id (`sub`). The email can change; this never does. */
  subject: string;
  /** Lower-cased. */
  email: string;
  /** Whether Google vouches that the account owns the email (`email_verified`). */
  emailVerified: boolean;
  givenName?: string;
  familyName?: string;
}

/**
 * Checks a Google ID token (the `credential` Google Identity Services hands the browser): its
 * signature, audience (our client id), issuer (Google) and expiry. Adapters: Google's published keys
 * (production), and a fake for tests.
 */
export interface GoogleIdTokenVerifier {
  /** The identity, or undefined if the token is not a valid, current ID token for this app. */
  verify(idToken: string): Promise<GoogleIdentity | undefined>;
}
