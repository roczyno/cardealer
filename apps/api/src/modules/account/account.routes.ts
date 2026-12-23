import {
  ChangePasswordRequestSchema,
  DeleteAccountRequestSchema,
  SetPasswordRequestSchema,
  UpdateProfileRequestSchema,
  type Profile,
  type SignInMethod,
} from "@cardealer/contracts";
import { Router } from "express";
import type { Dependencies } from "../../container.ts";
import type { ExternalIdentity, User } from "../../generated/prisma/client.ts";
import { createRateLimiter, type RateLimitRule } from "../../http/rate-limit.ts";
import { authGuards, currentUser } from "../auth/authenticate.ts";
import { passwordService } from "../auth/passwords.ts";
import { clearRefreshCookie } from "../auth/refresh-cookie.ts";
import { accountDeletion } from "./account-deletion.ts";

export const accountRateLimits = {
  /** Slows guessing the current password with a stolen session. */
  changePasswordPerUser: { name: "change-password:user", limit: 10, windowMs: 15 * 60 * 1000 },
  /** Deleting the account also confirms the password. */
  deleteAccountPerUser: { name: "delete-account:user", limit: 10, windowMs: 15 * 60 * 1000 },
} satisfies Record<string, RateLimitRule>;

/** A user with what the profile needs to list their sign-in methods. Load with `withIdentities`. */
export type ProfileUser = User & { externalIdentities: Array<Pick<ExternalIdentity, "provider">> };
export const withIdentities = { externalIdentities: { select: { provider: true } } } as const;

/** How a user can sign in. */
function signInMethods(user: ProfileUser): SignInMethod[] {
  const methods: SignInMethod[] = [];
  if (user.passwordHash) methods.push("PASSWORD");
  if (user.externalIdentities.some(({ provider }) => provider === "GOOGLE")) methods.push("GOOGLE");
  return methods;
}

export function toProfile(user: ProfileUser): Profile {
  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone,
    role: user.role,
    verified: user.emailVerifiedAt !== null,
    emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null,
    signInMethods: signInMethods(user),
  };
}

/** The signed-in user's own account: `/me`. */
export function accountRoutes(deps: Dependencies): Router {
  const { db } = deps;
  const router = Router();
  const auth = authGuards(deps);
  const limiter = createRateLimiter(deps);
  const passwords = passwordService(deps);
  const deletion = accountDeletion(deps);

  router.get("/me", auth.requireAuth, async (req, res) => {
    const user = await db.user.findUniqueOrThrow({ where: { id: currentUser(req).id }, include: withIdentities });
    res.set("Cache-Control", "no-store").json(toProfile(user) satisfies Profile);
  });

  router.patch("/me", auth.requireAuth, async (req, res) => {
    const changes = UpdateProfileRequestSchema.parse(req.body);
    const user = await db.user.update({
      where: { id: currentUser(req).id },
      data: { ...changes, updatedAt: deps.clock.now() },
      include: withIdentities,
    });
    res.set("Cache-Control", "no-store").json(toProfile(user) satisfies Profile);
  });

  router.post("/me/set-password", auth.requireAuth, async (req, res) => {
    const { password } = SetPasswordRequestSchema.parse(req.body);
    const { id: userId } = currentUser(req);
    await passwords.setPassword({ userId, password });
    const user = await db.user.findUniqueOrThrow({ where: { id: userId }, include: withIdentities });
    res.set("Cache-Control", "no-store").json(toProfile(user) satisfies Profile);
  });

  router.post("/me/password", auth.requireAuth, async (req, res) => {
    const { id: userId, sessionId } = currentUser(req);
    await limiter.hit(accountRateLimits.changePasswordPerUser, userId);
    const { currentPassword, newPassword } = ChangePasswordRequestSchema.parse(req.body);
    await passwords.changePassword({ userId, sessionId, currentPassword, newPassword });
    res.status(204).end();
  });

  router.delete("/me", auth.requireAuth, async (req, res) => {
    const { id: userId } = currentUser(req);
    await limiter.hit(accountRateLimits.deleteAccountPerUser, userId);
    const { currentPassword } = DeleteAccountRequestSchema.parse(req.body ?? {});
    await deletion.delete(userId, currentPassword);
    clearRefreshCookie(res, deps.config).status(204).end();
  });

  return router;
}
