import { z } from "zod";

/** Every error response from the API has this shape, whatever the status code. */
export const ErrorResponseSchema = z
  .object({
    message: z.string().meta({ example: "Route not found" }),
    code: z.string().meta({ description: "Stable, machine-readable error code", example: "NOT_FOUND" }),
    details: z.unknown().optional().meta({ description: "Extra structured information, e.g. validation issues" }),
  })
  .meta({ id: "ErrorResponse" });

export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;

/** Error codes shared by every route. Feature-specific codes live with their contracts. */
export const CommonErrorCode = {
  NotFound: "NOT_FOUND",
  ValidationFailed: "VALIDATION_FAILED",
  MalformedJson: "MALFORMED_JSON",
  PayloadTooLarge: "PAYLOAD_TOO_LARGE",
  BadRequest: "BAD_REQUEST",
  NotReady: "NOT_READY",
  RateLimited: "RATE_LIMITED",
  /** 401: no valid access token (missing, malformed, expired, or its session has ended). Refresh, then log in. */
  Unauthenticated: "UNAUTHENTICATED",
  /** 403: signed in, but only Verified Users may do this. */
  EmailNotVerified: "EMAIL_NOT_VERIFIED",
  /** 403: signed in, but not allowed (e.g. not an Admin). */
  Forbidden: "FORBIDDEN",
  Internal: "INTERNAL_ERROR",
} as const;
