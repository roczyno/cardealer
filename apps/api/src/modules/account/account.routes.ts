import {
  AccountErrorCode,
  SetPasswordRequestSchema,
  UpdateProfileRequestSchema,
  type Profile,
  type SignInMethod,
} from "@cardealer/contracts";
import { Router } from "express";
import type { Dependencies } from "../../container.ts";
import type { ExternalIdentity, User } from "../../generated/prisma/client.ts";
import { AppError } from "../../http/errors.ts";
import { authGuards, currentUser } from "../auth/authenticate.ts";
import { hashPassword } from "../auth/password.ts";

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
    const { id } = currentUser(req);
    const passwordHash = await hashPassword(password, deps.config.PASSWORD_HASH_ROUNDS);
    // Only ever fills an empty password: replacing one goes through change password, which checks the current one.
    const set = await db.user.updateMany({ where: { id, passwordHash: null }, data: { passwordHash, updatedAt: deps.clock.now() } });
    if (set.count === 0) {
      throw new AppError(409, AccountErrorCode.PasswordAlreadySet, "You already have a password. Change it instead.");
    }
    const user = await db.user.findUniqueOrThrow({ where: { id }, include: withIdentities });
    res.set("Cache-Control", "no-store").json(toProfile(user) satisfies Profile);
  });

  return router;
}
