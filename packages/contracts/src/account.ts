import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { PasswordSchema, PersonNameSchema } from "./auth.ts";
import { ErrorResponseSchema } from "./errors.ts";
import { jsonContent } from "./http.ts";
import { bearerSecurity, protectedResponses, RoleSchema } from "./sessions.ts";

/**
 * A Ghana phone number as people type it: local (`024 123 4567`) or international (`+233 24 123 4567`,
 * `00233...`, `233...`), with optional spaces, dashes, dots or brackets. Nine digits after the country
 * code, starting with 2, 3 or 5 (mobile networks and landlines).
 */
const GHANA_PHONE = /^(?:(?:\+|00)?2330?|0)([235]\d{8})$/;
export const PHONE_FORMAT_MESSAGE = "Enter a Ghana phone number, e.g. 024 123 4567";

/**
 * An optional Ghana phone number, normalised to E.164 (`+233241234567`). An empty string or null
 * clears it (null).
 */
export const PhoneSchema = z
  .string()
  .max(32, PHONE_FORMAT_MESSAGE)
  .nullable()
  .transform((value, ctx) => {
    const compact = (value ?? "").replace(/[\s().-]/g, "");
    if (compact === "") return null;
    const match = GHANA_PHONE.exec(compact);
    if (!match) {
      ctx.addIssue({ code: "custom", message: PHONE_FORMAT_MESSAGE });
      return z.NEVER;
    }
    return `+233${match[1]}`;
  })
  .meta({
    description: "A Ghana phone number, local or international; stored as +233XXXXXXXXX. Empty or null removes it.",
    example: "024 123 4567",
  });

/** The ways a user can sign in. GOOGLE appears once a Google identity is linked (1.7). */
export const SignInMethodSchema = z.enum(["PASSWORD", "GOOGLE"]).meta({ id: "SignInMethod" });
export type SignInMethod = z.infer<typeof SignInMethodSchema>;

/** The signed-in user's own profile, as the account page shows it. */
export const ProfileSchema = z
  .object({
    id: z.uuid(),
    email: z.string().meta({ description: "Can't be changed" }),
    firstName: z.string(),
    lastName: z.string(),
    phone: z.string().nullable().meta({ description: "E.164, e.g. +233241234567", example: "+233241234567" }),
    role: RoleSchema,
    verified: z.boolean().meta({ description: "Whether the user is a Verified User" }),
    emailVerifiedAt: z.iso.datetime().nullable().meta({ description: "When the email was verified" }),
    signInMethods: z.array(SignInMethodSchema).meta({ description: "How the user can sign in, e.g. [\"PASSWORD\"]" }),
  })
  .meta({ id: "Profile" });
export type Profile = z.infer<typeof ProfileSchema>;

/**
 * Changes to the user's own profile; every field is optional. Email and role can't be changed: any
 * other field is rejected.
 */
export const UpdateProfileRequestSchema = z
  .strictObject({
    firstName: PersonNameSchema("first name").optional().meta({ example: "Ama" }),
    lastName: PersonNameSchema("last name").optional().meta({ example: "Mensah" }),
    phone: PhoneSchema.optional(),
  })
  .meta({ id: "UpdateProfileRequest" });
export type UpdateProfileRequest = z.input<typeof UpdateProfileRequestSchema>;

/** A first password for an account that has none (a Google-only user). */
export const SetPasswordRequestSchema = z
  .object({ password: PasswordSchema })
  .meta({ id: "SetPasswordRequest" });
export type SetPasswordRequest = z.input<typeof SetPasswordRequestSchema>;

export const AccountErrorCode = {
  /** 409: the account already has a password; changing it needs the current one. */
  PasswordAlreadySet: "PASSWORD_ALREADY_SET",
} as const;
export type AccountErrorCode = (typeof AccountErrorCode)[keyof typeof AccountErrorCode];

export function registerAccountPaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: "get",
    path: "/api/v1/me",
    operationId: "getProfile",
    tags: ["Account"],
    summary: "Get your profile",
    description: "The signed-in user's profile, verification status and sign-in methods.",
    security: bearerSecurity,
    responses: {
      200: jsonContent(ProfileSchema, "Your profile"),
      ...protectedResponses,
    },
  });

  registry.registerPath({
    method: "patch",
    path: "/api/v1/me",
    operationId: "updateProfile",
    tags: ["Account"],
    summary: "Update your profile",
    description: "Changes your names and phone number. Fields left out are unchanged. Email and role can't be changed.",
    security: bearerSecurity,
    request: { body: { content: { "application/json": { schema: UpdateProfileRequestSchema } } } },
    responses: {
      200: jsonContent(ProfileSchema, "Your updated profile"),
      400: jsonContent(ErrorResponseSchema, "VALIDATION_FAILED, including for fields that can't be changed"),
      ...protectedResponses,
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
      409: jsonContent(ErrorResponseSchema, AccountErrorCode.PasswordAlreadySet),
      ...protectedResponses,
    },
  });
}
