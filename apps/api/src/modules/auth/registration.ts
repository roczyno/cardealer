import { VerificationErrorCode, type RegisterRequestSchema } from "@cardealer/contracts";
import type { z } from "zod";
import type { Dependencies } from "../../container.ts";
import { isUniqueViolation, type Transaction } from "../../db/client.ts";
import { signUpAttemptTemplate, verifyEmailTemplate } from "../../emails/templates.ts";
import type { User } from "../../generated/prisma/client.ts";
import { AppError } from "../../http/errors.ts";
import { consumeToken, issueToken, type TokenFailure } from "./one-time-tokens.ts";
import { hashPassword } from "./password.ts";

export const VERIFICATION_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

const tokenFailures: Record<TokenFailure, { code: string; message: string }> = {
  invalid: {
    code: VerificationErrorCode.TokenInvalid,
    message: "This verification link is not valid. Check that you copied the whole link, or request a new one.",
  },
  expired: { code: VerificationErrorCode.TokenExpired, message: "This verification link has expired. Request a new one." },
  used: { code: VerificationErrorCode.TokenUsed, message: "This verification link has already been used." },
  superseded: {
    code: VerificationErrorCode.TokenSuperseded,
    message: "This verification link has been replaced by a newer one. Use the latest link we sent, or request a new one.",
  },
};

type Registration = z.output<typeof RegisterRequestSchema>;

/**
 * Sign up and email verification. None of these operations reveal whether an email is registered:
 * register and resend behave identically for every address; only the inbox's owner learns more.
 */
export function registrationService({ db, clock, config, email, logger }: Dependencies) {
  const link = (path: string) => `${config.WEB_APP_URL}${path}`;

  /** Hands an email to the sender without waiting, so response times do not depend on delivery. */
  function deliver(to: string, rendered: { subject: string; text: string; html: string }) {
    email.send({ to, ...rendered }).catch((error: unknown) => {
      logger.error({ err: error, subject: rendered.subject }, "email delivery failed");
    });
  }

  function issueVerificationToken(tx: Transaction, userId: string) {
    return issueToken(tx, { userId, purpose: "EMAIL_VERIFICATION", now: clock.now(), ttlMs: VERIFICATION_TOKEN_TTL_MS });
  }

  const verifyUrl = (token: string) => link(`/verify-email?token=${token}`);

  async function sendVerification(user: User) {
    const token = await db.$transaction((tx) => issueVerificationToken(tx, user.id));
    deliver(user.email, verifyEmailTemplate({ firstName: user.firstName, verifyUrl: verifyUrl(token) }));
  }

  /** Tells an existing account's owner that someone tried to sign up with their email. */
  async function notifyAttemptedSignUp(user: User) {
    const token = user.emailVerifiedAt ? undefined : await db.$transaction((tx) => issueVerificationToken(tx, user.id));
    deliver(
      user.email,
      signUpAttemptTemplate({
        firstName: user.firstName,
        loginUrl: link("/login"),
        forgotPasswordUrl: link("/forgot-password"),
        verifyUrl: token ? verifyUrl(token) : undefined,
      }),
    );
  }

  return {
    async register(input: Registration): Promise<void> {
      // Hash even when the email is taken, so both paths take the same time.
      const passwordHash = await hashPassword(input.password, config.PASSWORD_HASH_ROUNDS);
      const existing = await db.user.findUnique({ where: { email: input.email } });
      if (existing) return notifyAttemptedSignUp(existing);

      const now = clock.now();
      let created: { user: User; token: string };
      try {
        created = await db.$transaction(async (tx) => {
          const user = await tx.user.create({
            data: {
              firstName: input.firstName,
              lastName: input.lastName,
              email: input.email,
              passwordHash,
              createdAt: now,
              updatedAt: now,
            },
          });
          return { user, token: await issueVerificationToken(tx, user.id) };
        });
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        // Lost a race with a concurrent sign-up for the same email.
        const winner = await db.user.findUniqueOrThrow({ where: { email: input.email } });
        return notifyAttemptedSignUp(winner);
      }
      deliver(created.user.email, verifyEmailTemplate({ firstName: created.user.firstName, verifyUrl: verifyUrl(created.token) }));
    },

    /** Makes the token's user a Verified User. Throws a distinct 400 for each kind of unusable token. */
    async verifyEmail(token: string): Promise<{ email: string }> {
      return db.$transaction(async (tx) => {
        const now = clock.now();
        const result = await consumeToken(tx, { token, purpose: "EMAIL_VERIFICATION", now });
        if (!result.ok) {
          const failure = tokenFailures[result.reason];
          throw new AppError(400, failure.code, failure.message);
        }
        await tx.user.updateMany({ where: { id: result.userId, emailVerifiedAt: null }, data: { emailVerifiedAt: now } });
        const user = await tx.user.findUniqueOrThrow({ where: { id: result.userId }, select: { email: true } });
        return { email: user.email };
      });
    },

    /** Sends a new link if the email belongs to an unverified account; otherwise does nothing. */
    async resendVerification(address: string): Promise<void> {
      const user = await db.user.findUnique({ where: { email: address } });
      if (user && !user.emailVerifiedAt) await sendVerification(user);
    },
  };
}
