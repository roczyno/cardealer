import { z } from "zod";
import type { GoogleIdentity } from "../../ports/google-id-token-verifier.ts";

/** The ID-token claims sign-in uses. Google sends `email_verified` as a boolean (older tokens: "true"). */
const ClaimsSchema = z.object({
  sub: z.string().min(1).max(255),
  email: z.email().max(254),
  email_verified: z.union([z.boolean(), z.enum(["true", "false"]).transform((value) => value === "true")]).default(false),
  given_name: z.string().optional(),
  family_name: z.string().optional(),
});

/** The identity in a token's claims, or undefined if a claim sign-in needs is missing. */
export function identityFromClaims(claims: unknown): GoogleIdentity | undefined {
  const parsed = ClaimsSchema.safeParse(claims);
  if (!parsed.success) return undefined;
  const { sub, email, email_verified, given_name, family_name } = parsed.data;
  return { subject: sub, email: email.toLowerCase(), emailVerified: email_verified, givenName: given_name, familyName: family_name };
}
