import { RealtimeErrorCode } from "@cardealer/contracts";
import type { RoomDefinition } from "../../realtime/realtime-server.ts";

/**
 * `user:<id>`: a user's own room (notifications, unread counts), only for that signed-in user. Their
 * sockets are disconnected when the session logs out (`RealtimeServer.disconnectSessions`).
 */
export function userRoom(): RoomDefinition {
  return {
    kind: "user",
    async authorize(user, id) {
      return user?.id === id ? null : RealtimeErrorCode.Forbidden;
    },
  };
}
