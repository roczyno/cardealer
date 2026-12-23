import type { Role } from "../generated/prisma/client.ts";
import { hashPassword } from "../modules/auth/password.ts";
import type { CommandContext } from "./command.ts";

/** The password of every sample user that has one. Development data only. */
export const SAMPLE_PASSWORD = "sample-password";

export interface SampleUser {
  email: string;
  firstName: string;
  lastName: string;
  role: Role;
  verified: boolean;
  /** Whether the user can sign in with SAMPLE_PASSWORD; Google-only users have no password. */
  hasPassword: boolean;
  /**
   * Google account (`sub`) linked to the user. Only the fake verifier (NODE_ENV=test, e.g. Playwright)
   * issues tokens for it: `fakeGoogleIdToken({ sub, email, email_verified })`.
   */
  googleSubject?: string;
  /** Shown in the seed's summary. */
  description: string;
}

/** One user per kind of account a developer needs to try things out. */
export const SAMPLE_USERS: readonly SampleUser[] = [
  {
    email: "verified@example.com",
    firstName: "Ama",
    lastName: "Mensah",
    role: "USER",
    verified: true,
    hasPassword: true,
    description: "Verified User: can bid and sell",
  },
  {
    email: "unverified@example.com",
    firstName: "Kofi",
    lastName: "Boateng",
    role: "USER",
    verified: false,
    hasPassword: true,
    description: "has not verified their email yet",
  },
  {
    email: "google-only@example.com",
    firstName: "Efua",
    lastName: "Owusu",
    role: "USER",
    verified: true,
    hasPassword: false,
    googleSubject: "sample-google-only",
    description: "Google-only: no password, linked to Google account sample-google-only",
  },
  {
    email: "admin@example.com",
    firstName: "Yaw",
    lastName: "Asante",
    role: "ADMIN",
    verified: true,
    hasPassword: true,
    description: "Admin",
  },
];

/**
 * Creates each sample user, or restores it to its sample state (role, verification, password)
 * if it already exists. Users that are not sample users are never touched.
 */
export async function seedSampleUsers({ db, clock, config, print }: CommandContext): Promise<void> {
  const passwordHash = await hashPassword(SAMPLE_PASSWORD, config.PASSWORD_HASH_ROUNDS);
  const now = clock.now();
  for (const sample of SAMPLE_USERS) {
    const state = {
      firstName: sample.firstName,
      lastName: sample.lastName,
      role: sample.role,
      emailVerifiedAt: sample.verified ? now : null,
      passwordHash: sample.hasPassword ? passwordHash : null,
      updatedAt: now,
    };
    const existing = await db.user.findUnique({ where: { email: sample.email }, select: { id: true } });
    const user = await db.user.upsert({ where: { email: sample.email }, create: { email: sample.email, ...state, createdAt: now }, update: state });
    // The sample user's links are exactly its sample Google account (if any).
    await db.externalIdentity.deleteMany({ where: { userId: user.id, NOT: { providerUserId: sample.googleSubject ?? "" } } });
    if (sample.googleSubject) {
      const link = { userId: user.id, email: sample.email };
      await db.externalIdentity.upsert({
        where: { provider_providerUserId: { provider: "GOOGLE", providerUserId: sample.googleSubject } },
        create: { provider: "GOOGLE", providerUserId: sample.googleSubject, ...link, createdAt: now, lastUsedAt: now },
        update: link,
      });
    }
    print(`${existing ? "Restored" : "Created"} ${sample.email} (${sample.description})`);
  }
  print();
  print(`Sample users with a password sign in with: ${SAMPLE_PASSWORD}`);
}
