import type { Dependencies } from "../container.ts";
import type { Transaction } from "../db/client.ts";

/** Queues a real-time event; it is sent only if, and once, the surrounding transaction commits. */
export type EmitAfterCommit = (room: string, event: string, message: unknown) => void;

/**
 * Runs `work` in one database transaction and sends what it emitted to the sockets in each room only
 * after the transaction has committed, in order (ADR-0003). If `work` throws, the transaction rolls
 * back, nothing is sent and the error propagates.
 *
 *     const message = await realtimeTransaction(deps, async (tx, emit) => {
 *       const row = await tx.message.create({ data });
 *       emit(RealtimeRoom.conversation(row.conversationId), "MESSAGE_SENT", toMessageView(row));
 *       return row;
 *     });
 *
 * Auction changes go through `afterCommit` (modules/auctions) and the AuctionEvents port instead.
 */
export async function realtimeTransaction<T>(
  { db, realtime }: Pick<Dependencies, "db" | "realtime">,
  work: (tx: Transaction, emit: EmitAfterCommit) => Promise<T>,
): Promise<T> {
  const pending: Array<{ room: string; event: string; message: unknown }> = [];
  const result = await db.$transaction((tx) => work(tx, (room, event, message) => pending.push({ room, event, message })));
  for (const { room, event, message } of pending) realtime.emit(room, event, message);
  return result;
}
