import { PasswordErrorCode, PasswordResetErrorCode } from "@cardealer/contracts";
import type { Dependencies } from "../../container.ts";
import type { Transaction } from "../../db/client.ts";
import { emailDelivery } from "../../emails/deliver.ts";
import { passwordChangedTemplate, passwordResetTemplate, type PasswordChangeKind } from "../../emails/templates.ts";
import type { SessionRevocationReason, User } from "../../generated/prisma/client.ts";
import { AppError } from "../../http/errors.ts";
import { consumeToken, issueToken, supersedeOutstanding, type TokenFailure } from "./one-time-tokens.ts";
import { hashPassword, verifyPassword } from "./password.ts";
import { sessionService } from "./sessions.ts";

export const PASSWORD_RESET_TOKEN_TTL_MS = 30 * 60 * 1000;

const passwordAlreadySet = () =>
  new AppError(409, PasswordErrorCode.PasswordAlreadySet, "You already have a password. Change it instead.");
const currentPasswordIncorrect = () =>
  new AppError(400, PasswordErrorCode.CurrentPasswordIncorrect, "Your current password is incorrect.");

const resetFailures: Record<TokenFailure, { code: string; message: string }> = {
  invalid: {
    code: PasswordResetErrorCode.TokenInvalid,
    message: "This reset link is not valid. Check that you copied the whole link, or request a new one.",
  },
  expired: { code: PasswordResetErrorCode.TokenExpired, message: "This reset link has expired. Request a new one." },
  used: { code: PasswordResetErrorCode.TokenUsed, message: "This reset link has already been used. Request a new one if you need it." },
  superseded: {
    code: PasswordResetErrorCode.TokenSuperseded,
    message: "This reset link has been replaced by a newer one. Use the latest link we sent, or request a new one.",
  },
};

/** Forgot, reset, change and (for Google-only users) set password. */
export function passwordService(deps: Dependencies) {
  const { db, clock, config } = deps;
  const deliver = emailDelivery(deps);
  const sessions = sessionService(deps);
  const link = (path: string) => `${config.WEB_APP_URL}${path}`;

  /**
   * Replaces a user's password: the one flow behind reset, change and (for Google-only users) set
   * password. Hashes the new password first (slow, so outside the transaction), then in one transaction
   * runs `claim`, which checks the caller may do this and returns the user id (or throws), stores the
   * hash and ends the user's sessions (if `endSessions` is given), keeping `keepSessionId`. Finally emails the owner.
   */
  async function replacePassword(options: {
    password: string;
    claim: (tx: Transaction) => Promise<string>;
    endSessions?: SessionRevocationReason;
    keepSessionId?: string;
    notice: PasswordChangeKind;
  }): Promise<User> {
    const passwordHash = await hashPassword(options.password, config.PASSWORD_HASH_ROUNDS);
    const user = await db.$transaction(async (tx) => {
      const userId = await options.claim(tx);
      const user = await tx.user.update({ where: { id: userId }, data: { passwordHash, updatedAt: clock.now() } });
      if (options.endSessions) await sessions.revokeAll(userId, options.endSessions, { except: options.keepSessionId, tx });
      return user;
    });
    if (options.endSessions) await deps.realtime.disconnectSessions({ userId: user.id, exceptSessionId: options.keepSessionId });
    deliver(user.email, passwordChangedTemplate({ firstName: user.firstName, how: options.notice, forgotPasswordUrl: link("/forgot-password") }));
    return user;
  }

  return {
    replacePassword,

    /** Emails a reset link if the email belongs to an account; otherwise does nothing. */
    async requestReset(address: string): Promise<void> {
      const user = await db.user.findUnique({ where: { email: address } });
      if (!user) return;
      const token = await db.$transaction((tx) =>
        issueToken(tx, { userId: user.id, purpose: "PASSWORD_RESET", now: clock.now(), ttlMs: PASSWORD_RESET_TOKEN_TTL_MS }),
      );
      deliver(user.email, passwordResetTemplate({ firstName: user.firstName, resetUrl: link(`/reset-password?token=${token}`) }));
    },

    /**
     * Sets a new password with a reset token and ends every session. Returns the user, for the caller
     * to sign in. Throws a distinct 400 for each kind of unusable token.
     */
    async resetPassword(token: string, password: string): Promise<{ userId: string }> {
      const user = await replacePassword({
        password,
        endSessions: "PASSWORD_RESET",
        notice: "reset",
        claim: async (tx) => {
          const now = clock.now();
          const result = await consumeToken(tx, { token, purpose: "PASSWORD_RESET", now });
          if (!result.ok) {
            const failure = resetFailures[result.reason];
            throw new AppError(400, failure.code, failure.message);
          }
          // The link reached the inbox, which is all verification proves (ADR-0009).
          await tx.user.updateMany({ where: { id: result.userId, emailVerifiedAt: null }, data: { emailVerifiedAt: now } });
          return result.userId;
        },
      });
      return { userId: user.id };
    },

    /**
     * Adds a first password to an account that has none (a Google-only user). Sessions are kept: no
     * credential was replaced. An account that has a password gets 409: replacing one needs the current one.
     */
    async setPassword(options: { userId: string; password: string }) {
      await replacePassword({
        password: options.password,
        notice: "set",
        claim: async (tx) => {
          // Conditional update: locks the row, so of two concurrent requests only one finds no password.
          const claimed = await tx.user.updateMany({ where: { id: options.userId, passwordHash: null }, data: { updatedAt: clock.now() } });
          if (claimed.count === 0) throw passwordAlreadySet();
          return options.userId;
        },
      });
    },

    /**
     * Changes the password of a signed-in user who knows their current one. Ends every other session,
     * keeping `sessionId`, and invalidates outstanding reset links.
     */
    async changePassword(options: { userId: string; sessionId: string; currentPassword: string; newPassword: string }) {
      const { passwordHash } = await db.user.findUniqueOrThrow({ where: { id: options.userId }, select: { passwordHash: true } });
      if (!passwordHash) {
        throw new AppError(409, PasswordErrorCode.PasswordNotSet, "Your account doesn't have a password yet. Set one instead.");
      }
      if (!(await verifyPassword(options.currentPassword, passwordHash))) throw currentPasswordIncorrect();

      await replacePassword({
        password: options.newPassword,
        endSessions: "PASSWORD_CHANGED",
        keepSessionId: options.sessionId,
        notice: "changed",
        claim: async (tx) => {
          // Refuse if the password changed since it was checked (a concurrent change or reset).
          const user = await tx.user.findUniqueOrThrow({ where: { id: options.userId }, select: { passwordHash: true } });
          if (user.passwordHash !== passwordHash) throw currentPasswordIncorrect();
          await supersedeOutstanding(tx, options.userId, "PASSWORD_RESET", clock.now());
          return options.userId;
        },
      });
    },
  };
}
