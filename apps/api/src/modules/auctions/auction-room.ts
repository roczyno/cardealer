import { RealtimeErrorCode } from "@cardealer/contracts";
import { z } from "zod";
import type { Dependencies } from "../../container.ts";
import type { RoomDefinition } from "../../realtime/realtime-server.ts";

const AuctionId = z.uuid();

/** `auction:<id>`: public, so anyone (signed in or not) may follow any Auction that exists. */
export function auctionRoom({ db }: Pick<Dependencies, "db">): RoomDefinition {
  return {
    kind: "auction",
    async authorize(_user, id) {
      if (!AuctionId.safeParse(id).success) return RealtimeErrorCode.RoomNotFound;
      const auction = await db.auction.findUnique({ where: { id }, select: { id: true } });
      return auction ? null : RealtimeErrorCode.RoomNotFound;
    },
  };
}
