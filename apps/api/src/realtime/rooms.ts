import type { Dependencies } from "../container.ts";
import { auctionRoom } from "../modules/auctions/auction-room.ts";
import { conversationRoom } from "../modules/conversations/conversation-room.ts";
import { userRoom } from "../modules/notifications/user-room.ts";
import type { RoomDefinition } from "./realtime-server.ts";

/**
 * Every kind of real-time room and who may join it. Add each module's room here (Conversations,
 * a user's own notifications, ...). See README.md, "Development > API conventions".
 */
export function roomDefinitions(deps: Dependencies): RoomDefinition[] {
  return [auctionRoom(deps), conversationRoom(deps), userRoom()];
}
