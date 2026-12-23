import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { ErrorResponseSchema } from "./errors.ts";
import { jsonContent } from "./http.ts";

/** Password policy, shared by the API and the web forms: 10–128 characters, no composition rules. */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

export const PasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(PASSWORD_MAX_LENGTH, `Use at most ${PASSWORD_MAX_LENGTH} characters`)
  .meta({ description: `${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} characters, no composition rules` });

/** An email address, trimmed and lower-cased: the form every account's email is stored and compared in. */
export const EmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter a valid email address").max(254, "Enter a valid email address"))
  .meta({ format: "email", maxLength: 254, example: "ama.mensah@example.com" });

/** A first or last name: trimmed, 1–100 characters. `label` appears in the error messages. */
export const PersonNameSchema = (label: string) =>
  z.string().trim().min(1, `Enter your ${label}`).max(100, `Use at most 100 characters for your ${label}`);

export const RegisterRequestSchema = z
  .object({
    firstName: PersonNameSchema("first name").meta({ example: "Ama" }),
    lastName: PersonNameSchema("last name").meta({ example: "Mensah" }),
    email: EmailSchema,
    password: PasswordSchema,
  })
  .meta({ id: "RegisterRequest" });
export type RegisterRequest = z.input<typeof RegisterRequestSchema>;

export const ResendVerificationRequestSchema = z
  .object({ email: EmailSchema })
  .meta({ id: "ResendVerificationRequest" });
export type ResendVerificationRequest = z.input<typeof ResendVerificationRequestSchema>;

export const VerifyEmailRequestSchema = z
  .object({
    token: z.string().min(1).max(512).meta({ description: "The token from the verification link" }),
  })
  .meta({ id: "VerifyEmailRequest" });
export type VerifyEmailRequest = z.infer<typeof VerifyEmailRequestSchema>;

/**
 * The response to every request whose outcome must not reveal whether an email is registered
 * (sign up, resend verification). It is identical in every case.
 */
export const AcceptedResponseSchema = z
  .object({ message: z.string() })
  .meta({ id: "AcceptedResponse" });
export type AcceptedResponse = z.infer<typeof AcceptedResponseSchema>;

export const VerifyEmailResponseSchema = z
  .object({
    status: z.literal("verified"),
    email: z.string().meta({ description: "The address that is now verified" }),
  })
  .meta({ id: "VerifyEmailResponse" });
export type VerifyEmailResponse = z.infer<typeof VerifyEmailResponseSchema>;

/** Why a verification link could not be used. Each needs a different way forward. */
export const VerificationErrorCode = {
  /** No such token: mistyped or truncated link. */
  TokenInvalid: "VERIFICATION_TOKEN_INVALID",
  /** Older than 24 hours. */
  TokenExpired: "VERIFICATION_TOKEN_EXPIRED",
  /** Already used once. */
  TokenUsed: "VERIFICATION_TOKEN_USED",
  /** Replaced by a newer link, or the email was verified with another link. */
  TokenSuperseded: "VERIFICATION_TOKEN_SUPERSEDED",
} as const;
export type VerificationErrorCode = (typeof VerificationErrorCode)[keyof typeof VerificationErrorCode];

const retryAfterHeader = z.string().meta({ description: "Seconds to wait before trying again", example: "3600" });

const rateLimitedResponse = {
  description: "Too many requests from this address or for this email. Wait `Retry-After` seconds.",
  headers: z.object({ "Retry-After": retryAfterHeader }),
  content: { "application/json": { schema: ErrorResponseSchema } },
};

export function registerAuthPaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: "post",
    path: "/api/v1/auth/register",
    operationId: "register",
    tags: ["Auth"],
    summary: "Sign up",
    description:
      "Creates an unverified account and emails a verification link (valid 24 hours). If the email is already " +
      "registered, the owner is emailed an attempted sign-up notice instead; the response is identical either way.",
    request: { body: { content: { "application/json": { schema: RegisterRequestSchema } } } },
    responses: {
      202: jsonContent(AcceptedResponseSchema, "Accepted: check the inbox"),
      400: jsonContent(ErrorResponseSchema, "VALIDATION_FAILED"),
      429: rateLimitedResponse,
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/v1/auth/verify-email",
    operationId: "verifyEmail",
    tags: ["Auth"],
    summary: "Verify an email address with the token from a verification link",
    request: { body: { content: { "application/json": { schema: VerifyEmailRequestSchema } } } },
    responses: {
      200: jsonContent(VerifyEmailResponseSchema, "The user is now a Verified User"),
      400: jsonContent(
        ErrorResponseSchema,
        `The link cannot be used: ${Object.values(VerificationErrorCode).join(", ")}, or VALIDATION_FAILED`,
      ),
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/v1/auth/resend-verification",
    operationId: "resendVerification",
    tags: ["Auth"],
    summary: "Send a new verification link",
    description:
      "Emails a new verification link to an unverified account, replacing earlier links. The response is " +
      "identical whether the email is unknown, unverified or already verified.",
    request: { body: { content: { "application/json": { schema: ResendVerificationRequestSchema } } } },
    responses: {
      202: jsonContent(AcceptedResponseSchema, "Accepted: check the inbox"),
      400: jsonContent(ErrorResponseSchema, "VALIDATION_FAILED"),
      429: rateLimitedResponse,
    },
  });
}
