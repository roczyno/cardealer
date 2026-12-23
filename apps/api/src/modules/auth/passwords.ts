import { PasswordResetErrorCode } from "@cardealer/contracts";
import type { Dependencies } from "../../container.ts";
import type { Transaction } from "../../db/client.ts";
import { emailDelivery } from "../../emails/deliver.ts";
import { passwordResetTemplate } from "../../emails/templates.ts";
import type { SessionRevocationReason } from "../../generated/prisma/client.ts";
import { AppError } from "../../http/errors.ts";
import { consumeToken, issueToken, type TokenFailure } from "./one-time-tokens.ts";
import { hashPassword } from "./password.ts";
import { sessionService } from "./sessions.ts";

export const PASSWORD_RESET_TOKEN_TTL_MS = 30 * 60 * 1000;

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

/** Forgot, reset and change password. */
export function passwordService(deps: Dependencies) {
  const { db, clock, config } = deps;
  const deliver = emailDelivery(deps);
  const sessions = sessionService(deps);
  const link = (path: string) => `${config.WEB_APP_URL}${path}`;

  /**
   * Stores a new password for a user and ends their sessions, all in `tx`: the one step shared by
   * reset, change and (for Google-only users) set password. `keepSessionId` keeps the caller's session.
   */
  async function storeNewPassword(
    tx: Transaction,
    options: { userId: string; password: string; endSessions: SessionRevocationReason; keepSessionId?: string },
  ) {
    const passwordHash = await hashPassword(options.password, config.PASSWORD_HASH_ROUNDS);
    await tx.user.update({ where: { id: options.userId }, data: { passwordHash, updatedAt: clock.now() } });
    await sessions.revokeAll(options.userId, options.endSessions, { except: options.keepSessionId, tx });
  }

  return {
    storeNewPassword,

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
      return db.$transaction(async (tx) => {
        const result = await consumeToken(tx, { token, purpose: "PASSWORD_RESET", now: clock.now() });
        if (!result.ok) {
          const failure = resetFailures[result.reason];
          throw new AppError(400, failure.code, failure.message);
        }
        await storeNewPassword(tx, { userId: result.userId, password, endSessions: "PASSWORD_RESET" });
        // The link reached the inbox, which is all verification proves.
        await tx.user.updateMany({ where: { id: result.userId, emailVerifiedAt: null }, data: { emailVerifiedAt: clock.now() } });
        return { userId: result.userId };
      });
    },
  };
}
