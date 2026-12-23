import { RealtimeErrorCode } from "@cardealer/contracts";
import { z } from "zod";
import type { Dependencies } from "../../container.ts";
import type { RoomDefinition } from "../../realtime/realtime-server.ts";
import { roleIn } from "./conversation-view.ts";

const ConversationId = z.uuid();

/**
 * `conversation:<id>`: private to its two participants. Anonymous sockets are refused (FORBIDDEN);
 * anyone else, like the REST API, is told there is no such room, so ids leak nothing.
 */
export function conversationRoom({ db }: Pick<Dependencies, "db">): RoomDefinition {
  return {
    kind: "conversation",
    async authorize(user, id) {
      if (!user) return RealtimeErrorCode.Forbidden;
      if (!ConversationId.safeParse(id).success) return RealtimeErrorCode.RoomNotFound;
      const conversation = await db.conversation.findUnique({ where: { id }, select: { sellerId: true, enquirerId: true } });
      return conversation && roleIn(conversation, user.id) ? null : RealtimeErrorCode.RoomNotFound;
    },
  };
}
