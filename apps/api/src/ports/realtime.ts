import type { Server as HttpServer } from "node:http";
import type { RealtimeErrorCode } from "@cardealer/contracts";
import type { AuthenticatedUser } from "../modules/auth/sessions.ts";

/** Who a socket is: the user its handshake token authenticated, or null for an anonymous socket. */
export type SocketUser = AuthenticatedUser | null;

/** May `user` join the room `<kind>:<id>`? Return a refusal code, or null to let them in. */
export type RoomAuthorizer = (
  user: SocketUser,
  id: string,
) => Promise<typeof RealtimeErrorCode.RoomNotFound | typeof RealtimeErrorCode.Forbidden | null>;

/** One kind of room, e.g. `auction` (public) or `conversation` (its two parties only). */
export interface RoomDefinition {
  kind: string;
  authorize: RoomAuthorizer;
}

export interface RealtimeHandlers {
  /** The user behind a handshake's access token, or undefined if the token or its session is no good. */
  authenticate(token: string): Promise<AuthenticatedUser | undefined>;
  rooms: RoomDefinition[];
}

/**
 * Real-time pushes to browsers (spec 2.5, ADR-0003): clients join rooms (`auction:<id>`, `user:<id>`,
 * ...) and receive the events emitted to them. Emit only after the change behind an event has
 * committed: use `realtimeTransaction` or `afterCommit`.
 */
export interface Realtime {
  /** Sends `event` to every client in `room`. Never throws: the change has already happened. */
  emit(room: string, event: string, message: unknown): void;
  /**
   * Disconnects the signed-in clients of ended sessions: those of session `sessionId`, or every one of
   * `userId`'s except `exceptSessionId`'s, so private rooms stop receiving. Never throws.
   */
  disconnectSessions(match: { sessionId: string } | { userId: string; exceptSessionId?: string }): Promise<void>;
  /** Serves clients on `server`: authenticates handshakes and authorises joins with `handlers`. */
  attach(server: HttpServer, handlers: RealtimeHandlers): void;
  /** Disconnects every client and stops serving (closes the HTTP server it is attached to). */
  close(): Promise<void>;
}
