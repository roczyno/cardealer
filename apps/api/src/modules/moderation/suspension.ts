import { SessionErrorCode } from "@cardealer/contracts";
import type { Transaction } from "../../db/client.ts";
import { AppError } from "../../http/errors.ts";
import { unauthenticated } from "../auth/sessions.ts";

export const accountSuspended = () =>
  new AppError(403, SessionErrorCode.AccountSuspended, "Your account is suspended. Contact CarDealer support.");

/**
 * Takes a share lock on the user's row for the rest of the transaction and throws ACCOUNT_SUSPENDED if
 * they are suspended (or UNAUTHENTICATED if they deleted their account). Suspension and account
 * deletion lock the row for update first, so a Bid (or anything else that must not slip in after
 * them) either commits before it, and is dealt with by it, or sees it. Callers that already hold the
 * row FOR UPDATE may call it too.
 */
export async function lockUnlessSuspended(tx: Transaction, userId: string): Promise<void> {
  const [row] = await tx.$queryRaw<Array<{ suspendedAt: Date | null; deletedAt: Date | null }>>`
    SELECT suspended_at AS "suspendedAt", deleted_at AS "deletedAt" FROM users WHERE id = ${userId}::uuid FOR SHARE`;
  if (row?.deletedAt) throw unauthenticated();
  if (row?.suspendedAt) throw accountSuspended();
}
