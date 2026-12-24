import { CommonErrorCode } from "@cardealer/contracts";
import type { Request, RequestHandler } from "express";
import type { Dependencies } from "../../container.ts";
import { AppError } from "../../http/errors.ts";
import { sessionService, unauthenticated, type AuthenticatedUser } from "./sessions.ts";

const authenticatedUsers = new WeakMap<Request, AuthenticatedUser>();

/**
 * The user a request is authenticated as. Only call it in a handler behind one of the guards from
 * `authGuards`; anywhere else it throws (a programming error, so a 500).
 */
export function currentUser(req: Request): AuthenticatedUser {
  const user = authenticatedUsers.get(req);
  if (!user) throw new Error("currentUser() called on a route without an auth guard");
  return user;
}

function bearerToken(req: Request): string | undefined {
  const match = /^Bearer ([^\s]+)$/i.exec(req.get("authorization") ?? "");
  return match?.[1];
}

/**
 * Route guards. Each one authenticates the request from `Authorization: Bearer <access token>` and
 * then checks its condition:
 *
 *     const auth = authGuards(deps);
 *     router.post("/auctions", auth.requireVerified, async (req, res) => { const user = currentUser(req); ... });
 *
 * - `requireAuth`: any signed-in user, else 401 UNAUTHENTICATED.
 * - `requireVerified`: a Verified User, else 403 EMAIL_NOT_VERIFIED.
 * - `requireAdmin`: an Admin, else 403 FORBIDDEN.
 *
 * `identify(req)` is for public routes that behave a little differently for a signed-in user: the
 * user a valid access token names, or undefined (no token, or one that is invalid or expired; never a 401).
 */
export function authGuards(deps: Dependencies) {
  const sessions = sessionService(deps);

  const guard =
    (check: (user: AuthenticatedUser) => AppError | undefined): RequestHandler =>
    async (req, _res, next) => {
      const token = bearerToken(req);
      const user = token ? await sessions.authenticate(token) : undefined;
      if (!user) throw unauthenticated();
      const denied = check(user);
      if (denied) throw denied;
      authenticatedUsers.set(req, user);
      next();
    };

  return {
    identify: async (req: Request): Promise<AuthenticatedUser | undefined> => {
      const token = bearerToken(req);
      return token ? sessions.authenticate(token) : undefined;
    },
    requireAuth: guard(() => undefined),
    requireVerified: guard((user) =>
      user.verified
        ? undefined
        : new AppError(403, CommonErrorCode.EmailNotVerified, "Verify your email address to do this."),
    ),
    requireAdmin: guard((user) =>
      user.role === "ADMIN" ? undefined : new AppError(403, CommonErrorCode.Forbidden, "Only Admins can do this."),
    ),
  };
}

export type AuthGuards = ReturnType<typeof authGuards>;
