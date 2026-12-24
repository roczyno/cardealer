import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { EmailSchema, PASSWORD_MAX_LENGTH } from "./auth.ts";
import { ErrorResponseSchema } from "./errors.ts";
import { jsonContent } from "./http.ts";

/** Name of the httpOnly cookie that carries the refresh token. It is only sent to `REFRESH_PATH`. */
export const REFRESH_COOKIE_NAME = "cardealer_refresh";
export const REFRESH_PATH = "/api/v1/auth/refresh";

export const RoleSchema = z.enum(["USER", "ADMIN"]).meta({ id: "Role" });
export type Role = z.infer<typeof RoleSchema>;

export const LoginRequestSchema = z
  .object({
    email: EmailSchema,
    // No policy check here: the password only has to match.
    password: z.string().min(1, "Enter your password").max(PASSWORD_MAX_LENGTH, "Incorrect email or password"),
  })
  .meta({ id: "LoginRequest" });
export type LoginRequest = z.input<typeof LoginRequestSchema>;

/** The signed-in user, as the web app needs it to render the session. */
export const SessionUserSchema = z
  .object({
    id: z.uuid(),
    email: z.string(),
    firstName: z.string(),
    lastName: z.string(),
    role: RoleSchema,
    verified: z.boolean().meta({ description: "Whether the user is a Verified User" }),
  })
  .meta({ id: "SessionUser" });
export type SessionUser = z.infer<typeof SessionUserSchema>;

/** Returned by log in and refresh. The refresh token travels separately, in the httpOnly cookie. */
export const SessionResponseSchema = z
  .object({
    accessToken: z.string().meta({
      description: "JWT (claims: sub = user id, role, verified, sid = session family). Send as `Authorization: Bearer`.",
    }),
    accessTokenExpiresAt: z.iso.datetime(),
    user: SessionUserSchema,
  })
  .meta({ id: "SessionResponse" });
export type SessionResponse = z.infer<typeof SessionResponseSchema>;

/** Session error codes. Codes every protected route can return (UNAUTHENTICATED, ...) are in CommonErrorCode. */
export const SessionErrorCode = {
  /** Wrong password, unknown email, or an account without a password: deliberately indistinguishable. */
  InvalidCredentials: "INVALID_CREDENTIALS",
  /** The refresh cookie is missing, unknown, expired, revoked or reused: log in again. */
  SessionExpired: "SESSION_EXPIRED",
  /** 403: the right password (or Google account), but an Admin has suspended the account. */
  AccountSuspended: "ACCOUNT_SUSPENDED",
} as const;
export type SessionErrorCode = (typeof SessionErrorCode)[keyof typeof SessionErrorCode];

/** Use as `security` on every path that needs an access token. */
export const bearerSecurity = [{ bearerAuth: [] }];

/** OpenAPI responses shared by protected paths. Spread into `responses`. */
export const protectedResponses = {
  401: jsonContent(ErrorResponseSchema, "UNAUTHENTICATED: missing, invalid or expired access token, or the session ended"),
};
export const verifiedOnlyResponses = {
  ...protectedResponses,
  403: jsonContent(ErrorResponseSchema, "EMAIL_NOT_VERIFIED: only Verified Users can do this"),
};
export const adminOnlyResponses = {
  ...protectedResponses,
  403: jsonContent(ErrorResponseSchema, "FORBIDDEN: only Admins can do this"),
};

const setRefreshCookie = z.string().meta({
  description: `Sets the rotated refresh token: \`${REFRESH_COOKIE_NAME}=...; Path=${REFRESH_PATH}; HttpOnly; Secure; SameSite\``,
});
const clearRefreshCookie = z.string().meta({ description: "Clears the refresh cookie" });

export function registerSessionPaths(registry: OpenAPIRegistry) {
  registry.registerComponent("securitySchemes", "bearerAuth", { type: "http", scheme: "bearer", bearerFormat: "JWT" });
  registry.registerComponent("securitySchemes", "refreshCookie", { type: "apiKey", in: "cookie", name: REFRESH_COOKIE_NAME });

  registry.registerPath({
    method: "post",
    path: "/api/v1/auth/login",
    operationId: "login",
    tags: ["Auth"],
    summary: "Log in with email and password",
    description:
      "Starts a session: returns an access token and sets the refresh cookie. Unverified users can log in; " +
      "the `verified` flag tells them apart.",
    request: { body: { content: { "application/json": { schema: LoginRequestSchema } } } },
    responses: {
      200: { ...jsonContent(SessionResponseSchema, "Signed in"), headers: z.object({ "Set-Cookie": setRefreshCookie }) },
      400: jsonContent(ErrorResponseSchema, "VALIDATION_FAILED"),
      401: jsonContent(ErrorResponseSchema, SessionErrorCode.InvalidCredentials),
      403: jsonContent(ErrorResponseSchema, `${SessionErrorCode.AccountSuspended}: an Admin suspended the account`),
      429: jsonContent(ErrorResponseSchema, "RATE_LIMITED: too many attempts from this address or for this email"),
    },
  });

  registry.registerPath({
    method: "post",
    path: REFRESH_PATH,
    operationId: "refreshSession",
    tags: ["Auth"],
    summary: "Get a new access token with the refresh cookie",
    description:
      "Rotates the refresh token: the cookie is replaced and the old token stops working. Presenting a token " +
      "that was already rotated ends that whole session (it may have been stolen).",
    security: [{ refreshCookie: [] }],
    responses: {
      200: { ...jsonContent(SessionResponseSchema, "Session renewed"), headers: z.object({ "Set-Cookie": setRefreshCookie }) },
      401: {
        ...jsonContent(ErrorResponseSchema, `${SessionErrorCode.SessionExpired}: log in again`),
        headers: z.object({ "Set-Cookie": clearRefreshCookie }),
      },
      429: jsonContent(ErrorResponseSchema, "RATE_LIMITED"),
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/v1/auth/logout",
    operationId: "logout",
    tags: ["Auth"],
    summary: "Log out this device",
    description: "Ends the session the access token belongs to and clears the refresh cookie.",
    security: bearerSecurity,
    responses: {
      204: { description: "Logged out", headers: z.object({ "Set-Cookie": clearRefreshCookie }) },
      ...protectedResponses,
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/v1/auth/logout-everywhere",
    operationId: "logoutEverywhere",
    tags: ["Auth"],
    summary: "Log out every device",
    description: "Ends every session of the signed-in user, including this one.",
    security: bearerSecurity,
    responses: {
      204: { description: "Logged out everywhere", headers: z.object({ "Set-Cookie": clearRefreshCookie }) },
      ...protectedResponses,
    },
  });
}
