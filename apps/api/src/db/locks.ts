import type { Transaction } from "./client.ts";

/**
 * Locks the user's row FOR UPDATE until the transaction ends. Serialises one user's competing work: Plan
 * purchases and the Auction limit, the AI Quota, suspension and account deletion (Bids, sign-ins and new
 * Auctions take the same row FOR SHARE in `lockUnlessSuspended`). Does nothing if there is no such user.
 */
export async function lockUser(tx: Transaction, userId: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
}
