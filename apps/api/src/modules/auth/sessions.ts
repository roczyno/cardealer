import { createHash, randomBytes } from "node:crypto";
import { CommonErrorCode, SessionErrorCode, type SessionResponse } from "@cardealer/contracts";
import type { Dependencies } from "../../container.ts";
import type { Transaction } from "../../db/client.ts";
import type { Role, SessionRevocationReason, User } from "../../generated/prisma/client.ts";
import { AppError } from "../../http/errors.ts";
import { lockUnlessSuspended } from "../moderation/suspension.ts";
import { accessTokens } from "./access-tokens.ts";
import { hashPassword, verifyPassword } from "./password.ts";

// Sessions: each log in starts a session family. The family hands out one refresh
// token at a time (30 days, httpOnly cookie, only its SHA-256 hash stored); refreshing rotates it.
// Presenting a token that was already rotated means two parties hold it, so the whole family is
// revoked. Access tokens (15 minutes) carry the family id and are only accepted while it is active.

/** The user a request is authenticated as. Read it with `currentUser(req)`. */
export interface AuthenticatedUser {
  id: string;
  role: Role;
  /** Whether the user is a Verified User (read from the database on every request, not from the token). */
  verified: boolean;
  /** The session family this request belongs to (e.g. to keep it when ending the user's other sessions). */
  sessionId: string;
}

/** A started or renewed session: the response body, plus the refresh token for the cookie. */
export interface IssuedSession {
  body: SessionResponse;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
}

const DAY = 24 * 60 * 60 * 1000;
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export const invalidCredentials = () =>
  new AppError(401, SessionErrorCode.InvalidCredentials, "Incorrect email or password.");
export const sessionExpired = () =>
  new AppError(401, SessionErrorCode.SessionExpired, "Your session has ended. Please log in again.");

type RefreshFailure = "unknown" | "revoked" | "expired" | "reused";

export function sessionService(deps: Dependencies) {
  const { db, clock, config, logger } = deps;
  const tokens = accessTokens(deps);
  const refreshTtlMs = config.REFRESH_TOKEN_TTL_DAYS * DAY;

  // Compared against when there is no password to check, so a missing account takes as long as a wrong password.
  let dummyHash: Promise<string> | undefined;
  const passwordToCompare = (user: User | null) =>
    user?.passwordHash ?? (dummyHash ??= hashPassword("no account has this password", config.PASSWORD_HASH_ROUNDS));

  async function issueRefreshToken(tx: Transaction, familyId: string, now: Date) {
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(now.getTime() + refreshTtlMs);
    await tx.refreshToken.create({ data: { familyId, tokenHash: hashToken(token), expiresAt, createdAt: now } });
    await tx.sessionFamily.update({ where: { id: familyId }, data: { lastUsedAt: now } });
    return { token, expiresAt };
  }

  async function respond(user: User, sessionId: string, refresh: { token: string; expiresAt: Date }): Promise<IssuedSession> {
    const verified = user.emailVerifiedAt !== null;
    const access = await tokens.issue({ userId: user.id, role: user.role, verified, sessionId });
    return {
      body: {
        accessToken: access.token,
        accessTokenExpiresAt: access.expiresAt.toISOString(),
        user: { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName, role: user.role, verified },
      },
      refreshToken: refresh.token,
      refreshTokenExpiresAt: refresh.expiresAt,
    };
  }

  async function revokeFamilies(
    where: { id?: string; userId?: string; NOT?: { id: string } },
    reason: SessionRevocationReason,
    client: Transaction | typeof db = db,
  ) {
    await client.sessionFamily.updateMany({ where: { ...where, revokedAt: null }, data: { revokedAt: clock.now(), revokedReason: reason } });
  }

  const service = {
    /**
     * Starts a new session family for a user (log in, password reset, Google sign-in). Throws
     * ACCOUNT_SUSPENDED (403) for a suspended user: that is what blocks every way of signing in.
     */
    async start(userId: string): Promise<IssuedSession> {
      const now = clock.now();
      const { user, familyId, refresh } = await db.$transaction(async (tx) => {
        // Suspension locks the row for update and revokes every family: no new one can start after it.
        await lockUnlessSuspended(tx, userId);
        const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
        const family = await tx.sessionFamily.create({ data: { userId, createdAt: now, lastUsedAt: now } });
        return { user, familyId: family.id, refresh: await issueRefreshToken(tx, family.id, now) };
      });
      return respond(user, familyId, refresh);
    },

    /** Checks email and password. Every failure is the same INVALID_CREDENTIALS error. */
    async login(email: string, password: string): Promise<IssuedSession> {
      const user = await db.user.findUnique({ where: { email } });
      const matches = await verifyPassword(password, await passwordToCompare(user));
      if (!user?.passwordHash || !matches) throw invalidCredentials();
      return service.start(user.id);
    },

    /** Rotates a refresh token. Reusing a rotated token revokes its family. Throws SESSION_EXPIRED on any failure. */
    async refresh(refreshToken: string): Promise<IssuedSession> {
      const now = clock.now();
      const result = await db.$transaction(async (tx) => {
        const fail = (reason: RefreshFailure, familyId?: string) => ({ ok: false as const, reason, familyId });
        const stored = await tx.refreshToken.findUnique({
          where: { tokenHash: hashToken(refreshToken) },
          include: { family: { include: { user: true } } },
        });
        if (!stored) return fail("unknown");
        const { family } = stored;
        if (family.revokedAt || family.user.suspendedAt) return fail("revoked", family.id);
        if (!stored.rotatedAt && stored.expiresAt.getTime() <= now.getTime()) return fail("expired", family.id);

        // Conditional claim: of two concurrent refreshes with one token, only one rotates it.
        const claimed = stored.rotatedAt
          ? { count: 0 }
          : await tx.refreshToken.updateMany({ where: { id: stored.id, rotatedAt: null }, data: { rotatedAt: now } });
        if (claimed.count === 0) {
          await tx.sessionFamily.updateMany({
            where: { id: family.id, revokedAt: null },
            data: { revokedAt: now, revokedReason: "TOKEN_REUSE" },
          });
          return fail("reused", family.id);
        }
        return { ok: true as const, user: family.user, familyId: family.id, refresh: await issueRefreshToken(tx, family.id, now) };
      });

      if (!result.ok) {
        if (result.reason === "reused") {
          logger.warn({ sessionFamilyId: result.familyId }, "refresh token reused: session family revoked");
          if (result.familyId) await deps.realtime.disconnectSessions({ sessionId: result.familyId });
        }
        throw sessionExpired();
      }
      return respond(result.user, result.familyId, result.refresh);
    },

    /** Ends one session family (log out) and disconnects its sockets. */
    async revoke(sessionId: string, reason: SessionRevocationReason): Promise<void> {
      await revokeFamilies({ id: sessionId }, reason);
      await deps.realtime.disconnectSessions({ sessionId });
    },

    /**
     * Ends every session family of a user, optionally keeping one (e.g. the current one on password change).
     * Disconnects their sockets; with `tx` (to end them together with the change that ends them) the
     * caller does that after commit, with `deps.realtime.disconnectSessions`.
     */
    async revokeAll(
      userId: string,
      reason: SessionRevocationReason,
      options: { except?: string; tx?: Transaction } = {},
    ): Promise<void> {
      await revokeFamilies({ userId, ...(options.except ? { NOT: { id: options.except } } : {}) }, reason, options.tx);
      if (!options.tx) await deps.realtime.disconnectSessions({ userId, exceptSessionId: options.except });
    },

    /** The user an access token belongs to, if the token is valid and its session is still active. */
    async authenticate(accessToken: string): Promise<AuthenticatedUser | undefined> {
      const claims = await tokens.verify(accessToken);
      if (!claims) return undefined;
      const family = await db.sessionFamily.findUnique({
        where: { id: claims.sessionId },
        select: { revokedAt: true, user: { select: { id: true, role: true, emailVerifiedAt: true, suspendedAt: true } } },
      });
      if (!family || family.revokedAt || family.user.suspendedAt || family.user.id !== claims.userId) return undefined;
      return { id: family.user.id, role: family.user.role, verified: family.user.emailVerifiedAt !== null, sessionId: claims.sessionId };
    },
  };
  return service;
}

export const unauthenticated = () =>
  Object.assign(new AppError(401, CommonErrorCode.Unauthenticated, "Log in to continue."), {
    headers: { "WWW-Authenticate": "Bearer" },
  });
