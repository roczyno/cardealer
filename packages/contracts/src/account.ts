import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { PASSWORD_MAX_LENGTH, PersonNameSchema } from "./auth.ts";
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

/**
 * Deleting your own account. Accounts with a password must confirm it; Google-only accounts have none
 * to give (the web app asks them to type a confirmation instead).
 */
export const DeleteAccountRequestSchema = z
  .strictObject({
    currentPassword: z
      .string()
      .min(1, "Enter your password")
      .max(PASSWORD_MAX_LENGTH, "Your password is incorrect")
      .optional()
      .meta({ description: "Required when the account has a password" }),
  })
  .meta({ id: "DeleteAccountRequest" });
export type DeleteAccountRequest = z.input<typeof DeleteAccountRequestSchema>;

/** The name everyone sees in place of a deleted account's. */
export const DELETED_USER_NAME = "Deleted user";

/** Something that must be settled before the account can be deleted. */
export const AccountDeletionBlockerSchema = z
  .object({
    kind: z.enum(["SELLING", "LEADING_BID", "PENDING_SALE"]).meta({
      description:
        "SELLING: you are the Seller of a Scheduled or Active Auction (close it before the first Bid, or wait for it to end). " +
        "LEADING_BID: you hold the Current Bid on an Active Auction (Bids are binding). " +
        "PENDING_SALE: you are a party to a Pending Sale (confirm it or mark it Fell Through).",
    }),
    auctionId: z.uuid(),
    title: z.string(),
    saleId: z.uuid().nullable().meta({ description: "Set for PENDING_SALE" }),
  })
  .meta({ id: "AccountDeletionBlocker" });
export type AccountDeletionBlocker = z.infer<typeof AccountDeletionBlockerSchema>;

export const AccountErrorCode = {
  /** 409: open Auctions, leading Bids or Pending Sales must be settled first; `details.blockers` lists them. */
  AccountHasOpenCommitments: "ACCOUNT_HAS_OPEN_COMMITMENTS",
  /** 400: the password confirming the deletion is missing or wrong. */
  PasswordIncorrect: "CURRENT_PASSWORD_INCORRECT",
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
    method: "delete",
    path: "/api/v1/me",
    operationId: "deleteAccount",
    tags: ["Account"],
    summary: "Delete your account",
    description:
      "Anonymises the account to \"Deleted user\" (placeholder email; password, phone and Google sign-in removed), " +
      "ends every session and live connection, and removes your notifications, email settings and Watchlist; a checkout " +
      "left open is marked failed. Bids, Sales, Ratings, Messages and paid Payments stay, shown as \"Deleted user\". " +
      "Conversations with you stay readable but take no new messages. Refused with 409 while you " +
      "sell a Scheduled or Active Auction, hold the Current Bid on an Active Auction, or are a party to a Pending Sale. " +
      "Clears the refresh cookie.",
    security: bearerSecurity,
    request: { body: { content: { "application/json": { schema: DeleteAccountRequestSchema } } } },
    responses: {
      204: { description: "Account deleted and signed out everywhere" },
      400: jsonContent(ErrorResponseSchema, `${AccountErrorCode.PasswordIncorrect} or VALIDATION_FAILED`),
      409: jsonContent(
        ErrorResponseSchema.extend({ details: z.object({ blockers: z.array(AccountDeletionBlockerSchema) }).optional() }),
        `${AccountErrorCode.AccountHasOpenCommitments}: settle the listed Auctions and Sales first`,
      ),
      ...protectedResponses,
    },
  });
}
