import { UpdateProfileRequestSchema, type Profile, type SignInMethod } from "@cardealer/contracts";
import { Router } from "express";
import type { Dependencies } from "../../container.ts";
import type { User } from "../../generated/prisma/client.ts";
import { authGuards, currentUser } from "../auth/authenticate.ts";

/** How a user can sign in. (Google identities, 1.7, will add "GOOGLE".) */
function signInMethods(user: User): SignInMethod[] {
  const methods: SignInMethod[] = [];
  if (user.passwordHash) methods.push("PASSWORD");
  return methods;
}

export function toProfile(user: User): Profile {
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
    const user = await db.user.findUniqueOrThrow({ where: { id: currentUser(req).id } });
    res.set("Cache-Control", "no-store").json(toProfile(user) satisfies Profile);
  });

  router.patch("/me", auth.requireAuth, async (req, res) => {
    const changes = UpdateProfileRequestSchema.parse(req.body);
    const user = await db.user.update({ where: { id: currentUser(req).id }, data: { ...changes, updatedAt: deps.clock.now() } });
    res.set("Cache-Control", "no-store").json(toProfile(user) satisfies Profile);
  });

  return router;
}
