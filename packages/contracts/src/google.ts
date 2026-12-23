import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { ErrorResponseSchema } from "./errors.ts";
import { jsonContent } from "./http.ts";
import { SessionResponseSchema } from "./sessions.ts";

export const GoogleSignInRequestSchema = z
  .object({
    credential: z.string().min(1).max(8192).meta({
      description: "The Google ID token Google Identity Services gives the browser (`credential` in its callback)",
    }),
  })
  .meta({ id: "GoogleSignInRequest" });
export type GoogleSignInRequest = z.infer<typeof GoogleSignInRequestSchema>;

/** The Sign-in Methods the API offers besides email and password, and what the web app needs to show them. */
export const AvailableSignInMethodsSchema = z
  .object({
    google: z
      .object({ clientId: z.string().meta({ description: "OAuth client id to initialise Google Identity Services with" }) })
      .nullable()
      .meta({ description: "Null when Google sign-in is off: hide the button" }),
  })
  .meta({ id: "AvailableSignInMethods" });
export type AvailableSignInMethods = z.infer<typeof AvailableSignInMethodsSchema>;

export const GoogleSignInErrorCode = {
  /** 401: the token is not a valid, current Google ID token for this app. Try again. */
  TokenInvalid: "GOOGLE_TOKEN_INVALID",
  /**
   * 409: an account with this email exists but Google does not vouch for the email, so the Google
   * account is not linked. Log in with your password instead.
   */
  EmailNotVerified: "GOOGLE_EMAIL_NOT_VERIFIED",
  /** 409: the account with this email is already linked to a different Google account. */
  AccountLinkedElsewhere: "GOOGLE_ACCOUNT_LINKED_ELSEWHERE",
  /** 404: Google sign-in is turned off on this server. */
  Unavailable: "GOOGLE_SIGN_IN_UNAVAILABLE",
} as const;
export type GoogleSignInErrorCode = (typeof GoogleSignInErrorCode)[keyof typeof GoogleSignInErrorCode];

export function registerGooglePaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: "get",
    path: "/api/v1/auth/sign-in-methods",
    operationId: "getAvailableSignInMethods",
    tags: ["Auth"],
    summary: "Sign-in options besides email and password",
    description: "Tells the web app whether to show the Google button, and the client id to use.",
    responses: { 200: jsonContent(AvailableSignInMethodsSchema, "The available sign-in methods") },
  });

  registry.registerPath({
    method: "post",
    path: "/api/v1/auth/google",
    operationId: "signInWithGoogle",
    tags: ["Auth"],
    summary: "Sign in with Google",
    description:
      "Starts a session from a Google ID token, like log in. Finds the user by their linked Google account; " +
      "else links the account with the same email, only if Google reports the email as verified; else creates " +
      "a new account (a Verified User if Google's email is verified).",
    request: { body: { content: { "application/json": { schema: GoogleSignInRequestSchema } } } },
    responses: {
      200: {
        ...jsonContent(SessionResponseSchema, "Signed in"),
        headers: z.object({ "Set-Cookie": z.string().meta({ description: "Sets the refresh cookie, as log in does" }) }),
      },
      400: jsonContent(ErrorResponseSchema, "VALIDATION_FAILED"),
      401: jsonContent(ErrorResponseSchema, GoogleSignInErrorCode.TokenInvalid),
      404: jsonContent(ErrorResponseSchema, GoogleSignInErrorCode.Unavailable),
      409: jsonContent(
        ErrorResponseSchema,
        `The Google account can't be linked to the existing account with its email: ${GoogleSignInErrorCode.EmailNotVerified} or ${GoogleSignInErrorCode.AccountLinkedElsewhere}`,
      ),
      429: jsonContent(ErrorResponseSchema, "RATE_LIMITED"),
    },
  });
}
