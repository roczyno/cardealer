import { GoogleSignInErrorCode } from "@cardealer/contracts";
import type { Dependencies } from "../../container.ts";
import { isUniqueViolation } from "../../db/client.ts";
import type { User } from "../../generated/prisma/client.ts";
import { AppError } from "../../http/errors.ts";
import type { GoogleIdentity } from "../../ports/google-id-token-verifier.ts";
import { sessionService, type IssuedSession } from "./sessions.ts";

const tokenInvalid = () =>
  new AppError(401, GoogleSignInErrorCode.TokenInvalid, "Google sign-in didn't work. Please try again.");
const emailNotVerified = () =>
  new AppError(
    409,
    GoogleSignInErrorCode.EmailNotVerified,
    "There's already an account with this email, and Google hasn't verified that this Google account owns it. " +
      "Log in with your email and password instead.",
  );
const linkedElsewhere = () =>
  new AppError(
    409,
    GoogleSignInErrorCode.AccountLinkedElsewhere,
    "The account with this email is linked to a different Google account. Sign in with that one, or with your password.",
  );
const unavailable = () =>
  new AppError(404, GoogleSignInErrorCode.Unavailable, "Google sign-in is not available. Log in with your email and password.");

/** Names for a new account: Google's given and family names, else the email's local part. */
function namesFor(identity: GoogleIdentity) {
  const fallback = identity.email.split("@")[0] ?? "CarDealer";
  const clip = (name: string | undefined) => name?.trim().slice(0, 100) || undefined;
  return { firstName: clip(identity.givenName) ?? clip(fallback) ?? "CarDealer", lastName: clip(identity.familyName) ?? "" };
}

/**
 * Google sign-in. The user is found by, in order: their linked Google identity; else the account with
 * the same email, which is linked only if Google vouches for the email; else a new account is created
 * (a Verified User if Google vouches for the email).
 */
export function googleSignInService(deps: Dependencies) {
  const { db, clock, google } = deps;
  const sessions = sessionService(deps);

  async function createAccount(identity: GoogleIdentity): Promise<User> {
    const now = clock.now();
    return db.user.create({
      data: {
        ...namesFor(identity),
        email: identity.email,
        passwordHash: null,
        emailVerifiedAt: identity.emailVerified ? now : null,
        createdAt: now,
        updatedAt: now,
        externalIdentities: {
          create: { provider: "GOOGLE", providerUserId: identity.subject, email: identity.email, createdAt: now, lastUsedAt: now },
        },
      },
    });
  }

  /** The user already linked to this Google account, noting the sign-in. */
  async function linkedUser(identity: GoogleIdentity): Promise<User | undefined> {
    const linked = await db.externalIdentity.updateManyAndReturn({
      where: { provider: "GOOGLE", providerUserId: identity.subject },
      data: { email: identity.email, lastUsedAt: clock.now() },
      include: { user: true },
    });
    return linked[0]?.user;
  }

  /**
   * Links the account with the identity's email, if there is one. Only when Google vouches for the email:
   * otherwise anyone could add an unverified address to a Google account and take over the account.
   * If the account was never verified, whoever created it never proved they own the email, so its
   * password and sessions are cancelled and the Google user, who has proved it, takes it over (ADR-0009).
   */
  async function linkAccountWithSameEmail(identity: GoogleIdentity): Promise<User | undefined> {
    const existing = await db.user.findUnique({
      where: { email: identity.email },
      include: { externalIdentities: { where: { provider: "GOOGLE" }, select: { id: true } } },
    });
    if (!existing) return undefined;
    if (!identity.emailVerified) throw emailNotVerified();
    if (existing.externalIdentities.length > 0) throw linkedElsewhere();

    const now = clock.now();
    return db.$transaction(async (tx) => {
      await tx.externalIdentity.create({
        data: { userId: existing.id, provider: "GOOGLE", providerUserId: identity.subject, email: identity.email, createdAt: now, lastUsedAt: now },
      });
      if (existing.emailVerifiedAt) return existing;
      await tx.sessionFamily.updateMany({
        where: { userId: existing.id, revokedAt: null },
        data: { revokedAt: now, revokedReason: "UNVERIFIED_ACCOUNT_CLAIMED" },
      });
      return tx.user.update({ where: { id: existing.id }, data: { emailVerifiedAt: now, passwordHash: null, updatedAt: now } });
    });
  }

  async function findOrCreateUser(identity: GoogleIdentity): Promise<User> {
    return (await linkedUser(identity)) ?? (await linkAccountWithSameEmail(identity)) ?? createAccount(identity);
  }

  return {
    async signIn(idToken: string): Promise<IssuedSession> {
      if (!google) throw unavailable();
      const identity = await google.verify(idToken);
      if (!identity) throw tokenInvalid();
      let user: User;
      try {
        user = await findOrCreateUser(identity);
      } catch (error) {
        // A concurrent sign-in with the same Google account (or email) got there first: use its result.
        if (!isUniqueViolation(error)) throw error;
        user = await findOrCreateUser(identity);
      }
      return sessions.start(user.id);
    },
  };
}
