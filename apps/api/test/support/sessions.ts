import { randomUUID } from "node:crypto";
import { REFRESH_COOKIE_NAME } from "@cardealer/contracts";
import type { Role } from "../../src/generated/prisma/client.ts";
import { hashPassword } from "../../src/modules/auth/password.ts";
import type { createTestApp } from "./test-app.ts";

type TestApp = ReturnType<typeof createTestApp>;

export const DEFAULT_PASSWORD = "correct horse battery";

export interface UserOptions {
  email?: string;
  password?: string;
  firstName?: string;
  lastName?: string;
  /** A Verified User (default true). */
  verified?: boolean;
  role?: Role;
  /** False for a Google-only account with no password. */
  withPassword?: boolean;
}

/**
 * Puts a user straight into the database: the "given" of a test, not the behaviour under test.
 * (Sign up and verification have their own HTTP tests; Admins can only be made outside the API.)
 */
export async function createUser(app: TestApp, options: UserOptions = {}) {
  const password = options.password ?? DEFAULT_PASSWORD;
  const now = app.clock.now();
  const user = await app.deps.db.user.create({
    data: {
      firstName: options.firstName ?? "Ama",
      lastName: options.lastName ?? "Mensah",
      email: (options.email ?? `user-${randomUUID()}@example.com`).toLowerCase(),
      passwordHash: options.withPassword === false ? null : await hashPassword(password, app.deps.config.PASSWORD_HASH_ROUNDS),
      role: options.role ?? "USER",
      emailVerifiedAt: options.verified === false ? null : now,
      createdAt: now,
      updatedAt: now,
    },
  });
  return { ...user, password };
}

/** The refresh token a response set in the refresh cookie, if any. */
export function refreshTokenFrom(response: { get(name: string): string[] | string | undefined }): string | undefined {
  const cookies = [response.get("Set-Cookie") ?? []].flat();
  const cookie = cookies.find((line) => line.startsWith(`${REFRESH_COOKIE_NAME}=`));
  const value = cookie?.slice(REFRESH_COOKIE_NAME.length + 1).split(";")[0];
  return value ? decodeURIComponent(value) : undefined;
}

/** A Cookie header carrying a refresh token. */
export const refreshCookie = (token: string) => `${REFRESH_COOKIE_NAME}=${token}`;

/**
 * Creates a user and logs them in through POST /auth/login. By default a Verified User with role USER:
 *
 *     const ama = await signIn(app);                         // verified user
 *     const kofi = await signIn(app, { verified: false });   // unverified
 *     const admin = await signIn(app, { role: "ADMIN" });
 *     await app.http.post("/api/v1/...").set(ama.auth).send(...);
 */
export async function signIn(app: TestApp, options: UserOptions = {}) {
  return logInAs(app, await createUser(app, options));
}

/**
 * Logs an existing user in again through POST /auth/login, e.g. after moving the clock past their
 * access token's 15 minutes: `const fresh = await logInAs(app, ama.user)`.
 */
export async function logInAs(app: TestApp, user: { email: string; password: string; [key: string]: unknown }) {
  const response = await app.http.post("/api/v1/auth/login").send({ email: user.email, password: user.password });
  if (response.status !== 200) throw new Error(`Log in failed: ${response.status} ${JSON.stringify(response.body)}`);
  const accessToken: string = response.body.accessToken;
  const refreshToken = refreshTokenFrom(response);
  if (!refreshToken) throw new Error("Log in did not set the refresh cookie");
  return {
    user: user as Awaited<ReturnType<typeof createUser>>,
    accessToken,
    refreshToken,
    /** Pass to `.set(...)` on a supertest request. */
    auth: { Authorization: `Bearer ${accessToken}` },
  };
}
