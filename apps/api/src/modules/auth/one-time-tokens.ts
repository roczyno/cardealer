import { createHash, randomBytes } from "node:crypto";
import type { Transaction } from "../../db/client.ts";
import type { TokenPurpose } from "../../generated/prisma/client.ts";

// Single-use tokens sent by email (verification now; password reset later). Only a SHA-256 hash
// is stored, so a database leak does not leak usable links. A user has at most one outstanding
// token per purpose: issuing a new one supersedes the rest, and so does using one.

export type TokenFailure = "invalid" | "expired" | "used" | "superseded";
export type ConsumeResult = { ok: true; userId: string } | { ok: false; reason: TokenFailure };

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Invalidates a user's outstanding tokens of one purpose (e.g. reset links, once the password is changed). */
export function supersedeOutstanding(tx: Transaction, userId: string, purpose: TokenPurpose, now: Date) {
  return tx.oneTimeToken.updateMany({
    where: { userId, purpose, usedAt: null, supersededAt: null },
    data: { supersededAt: now },
  });
}

/** Issues a new token valid for `ttlMs`, superseding the user's outstanding ones. Returns the raw token. */
export async function issueToken(
  tx: Transaction,
  options: { userId: string; purpose: TokenPurpose; now: Date; ttlMs: number },
): Promise<string> {
  const { userId, purpose, now, ttlMs } = options;
  await supersedeOutstanding(tx, userId, purpose, now);
  const token = randomBytes(32).toString("base64url");
  await tx.oneTimeToken.create({
    data: { userId, purpose, tokenHash: hashToken(token), expiresAt: new Date(now.getTime() + ttlMs), createdAt: now },
  });
  return token;
}

/**
 * Uses a token exactly once. On success the user's other outstanding tokens for the same purpose
 * are superseded. Run inside the transaction that applies the token's effect.
 */
export async function consumeToken(
  tx: Transaction,
  options: { token: string; purpose: TokenPurpose; now: Date },
): Promise<ConsumeResult> {
  const { token, purpose, now } = options;
  const stored = await tx.oneTimeToken.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!stored || stored.purpose !== purpose) return { ok: false, reason: "invalid" };
  if (stored.usedAt) return { ok: false, reason: "used" };
  if (stored.supersededAt) return { ok: false, reason: "superseded" };
  if (stored.expiresAt.getTime() <= now.getTime()) return { ok: false, reason: "expired" };

  // Conditional claim: of two concurrent uses, only one updates the row.
  const claimed = await tx.oneTimeToken.updateMany({
    where: { id: stored.id, usedAt: null, supersededAt: null },
    data: { usedAt: now },
  });
  if (claimed.count === 0) return { ok: false, reason: "used" };
  await supersedeOutstanding(tx, stored.userId, purpose, now);
  return { ok: true, userId: stored.userId };
}
