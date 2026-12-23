import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { ProfileSchema } from "./account.ts";
import { AcceptedResponseSchema, EmailSchema, PASSWORD_MAX_LENGTH, PasswordSchema } from "./auth.ts";
import { ErrorResponseSchema } from "./errors.ts";
import { jsonContent } from "./http.ts";
import { bearerSecurity, protectedResponses, REFRESH_COOKIE_NAME, REFRESH_PATH, SessionResponseSchema } from "./sessions.ts";

// Forgot, reset and change password (1.6), and set password for Google-only users (1.7).

export const ForgotPasswordRequestSchema = z.object({ email: EmailSchema }).meta({ id: "ForgotPasswordRequest" });
export type ForgotPasswordRequest = z.input<typeof ForgotPasswordRequestSchema>;

export const ResetPasswordRequestSchema = z
  .object({
    token: z.string().min(1).max(512).meta({ description: "The token from the reset link" }),
    password: PasswordSchema,
  })
  .meta({ id: "ResetPasswordRequest" });
export type ResetPasswordRequest = z.input<typeof ResetPasswordRequestSchema>;

/** The current password only has to match, so it gets no policy check. */
export const CurrentPasswordSchema = z
  .string()
  .min(1, "Enter your current password")
  .max(PASSWORD_MAX_LENGTH, "Your current password is incorrect");

export const ChangePasswordRequestSchema = z
  .object({
    currentPassword: CurrentPasswordSchema,
    newPassword: PasswordSchema,
  })
  .meta({ id: "ChangePasswordRequest" });
export type ChangePasswordRequest = z.input<typeof ChangePasswordRequestSchema>;

/** Why a password reset link could not be used. Each needs a different way forward. */
export const PasswordResetErrorCode = {
  /** No such token: mistyped or truncated link. */
  TokenInvalid: "RESET_TOKEN_INVALID",
  /** Older than 30 minutes. */
  TokenExpired: "RESET_TOKEN_EXPIRED",
  /** Already used once. */
  TokenUsed: "RESET_TOKEN_USED",
  /** Replaced by a newer link, or the password was already reset with another link. */
  TokenSuperseded: "RESET_TOKEN_SUPERSEDED",
} as const;
export type PasswordResetErrorCode = (typeof PasswordResetErrorCode)[keyof typeof PasswordResetErrorCode];

/** A first password for an account that has none (a Google-only user). */
export const SetPasswordRequestSchema = z.object({ password: PasswordSchema }).meta({ id: "SetPasswordRequest" });
export type SetPasswordRequest = z.input<typeof SetPasswordRequestSchema>;

export const PasswordErrorCode = {
  /** Change password: the current password does not match. */
  CurrentPasswordIncorrect: "CURRENT_PASSWORD_INCORRECT",
  /** Change password: the account has no password yet (Google-only); it must set one instead. */
  PasswordNotSet: "PASSWORD_NOT_SET",
  /** Set password: the account already has a password; changing it needs the current one. */
  PasswordAlreadySet: "PASSWORD_ALREADY_SET",
} as const;
export type PasswordErrorCode = (typeof PasswordErrorCode)[keyof typeof PasswordErrorCode];

const rateLimited = jsonContent(ErrorResponseSchema, "RATE_LIMITED: too many attempts. Wait `Retry-After` seconds.");
const setRefreshCookie = z.string().meta({
  description: `Sets the refresh token of the new session: \`${REFRESH_COOKIE_NAME}=...; Path=${REFRESH_PATH}; HttpOnly; Secure; SameSite\``,
});

export function registerPasswordPaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: "post",
    path: "/api/v1/auth/forgot-password",
    operationId: "forgotPassword",
    tags: ["Auth"],
    summary: "Email a password reset link",
    description:
      "Emails a single-use reset link, valid 30 minutes, to the account with this email, replacing earlier links. " +
      "The response is identical whether or not the email is registered.",
    request: { body: { content: { "application/json": { schema: ForgotPasswordRequestSchema } } } },
    responses: {
      202: jsonContent(AcceptedResponseSchema, "Accepted: check the inbox"),
      400: jsonContent(ErrorResponseSchema, "VALIDATION_FAILED"),
      429: rateLimited,
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/v1/auth/reset-password",
    operationId: "resetPassword",
    tags: ["Auth"],
    summary: "Set a new password with the token from a reset link",
    description:
      "Sets the password, ends every session of the account, invalidates its other reset links, emails a " +
      "\"password changed\" notice, and signs the user in (like log in). Using the emailed link also verifies the email.",
    request: { body: { content: { "application/json": { schema: ResetPasswordRequestSchema } } } },
    responses: {
      200: { ...jsonContent(SessionResponseSchema, "Password reset and signed in"), headers: z.object({ "Set-Cookie": setRefreshCookie }) },
      400: jsonContent(
        ErrorResponseSchema,
        `The link cannot be used: ${Object.values(PasswordResetErrorCode).join(", ")}, or VALIDATION_FAILED`,
      ),
      429: rateLimited,
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/v1/me/password",
    operationId: "changePassword",
    tags: ["Account"],
    summary: "Change your password",
    description:
      "Requires the current password. Ends every other session (this one stays signed in) and emails a " +
      "\"password changed\" notice.",
    security: bearerSecurity,
    request: { body: { content: { "application/json": { schema: ChangePasswordRequestSchema } } } },
    responses: {
      204: { description: "Password changed" },
      400: jsonContent(ErrorResponseSchema, `${PasswordErrorCode.CurrentPasswordIncorrect} or VALIDATION_FAILED`),
      409: jsonContent(ErrorResponseSchema, `${PasswordErrorCode.PasswordNotSet}: the account has no password to change`),
      ...protectedResponses,
      429: rateLimited,
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/v1/me/set-password",
    operationId: "setPassword",
    tags: ["Account"],
    summary: "Add a password to an account that has none",
    description:
      "For Google-only users: adds email-and-password sign-in. Accounts that already have a password get 409; " +
      "changing a password needs the current one.",
    security: bearerSecurity,
    request: { body: { content: { "application/json": { schema: SetPasswordRequestSchema } } } },
    responses: {
      200: jsonContent(ProfileSchema, "Your profile, now listing PASSWORD among your sign-in methods"),
      400: jsonContent(ErrorResponseSchema, "VALIDATION_FAILED: the password breaks the password policy"),
      409: jsonContent(ErrorResponseSchema, PasswordErrorCode.PasswordAlreadySet),
      ...protectedResponses,
    },
  });
}
