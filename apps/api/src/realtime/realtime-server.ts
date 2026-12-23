import type { Server as HttpServer } from "node:http";
import {
  JoinRoomRequestSchema,
  REALTIME_PATH,
  RealtimeClientMessage,
  RealtimeErrorCode,
  type RoomAck,
} from "@cardealer/contracts";
import { Server, type Socket } from "socket.io";
import type { Config } from "../config.ts";
import type { Logger } from "../logger.ts";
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

/** How many rooms one connection may be in at once (a detail page needs one or two). */
export const MAX_ROOMS_PER_SOCKET = 50;

interface SocketData {
  user: SocketUser;
}

const refusal = (code: RealtimeErrorCode, message: string): RoomAck => ({ ok: false, code, message });

/**
 * The Socket.IO server (spec 2.5, ADR-0003). Created with the container so anything can `emit` from
 * the start (emits before `attach`, e.g. in REST-only tests, reach nobody); `attach` puts it on the
 * HTTP server with its connection rules. Sockets only receive: they send nothing but `join`/`leave`.
 *
 * Emit only after the change behind an event has committed: use `realtimeTransaction` or `afterCommit`.
 */
export class RealtimeServer {
  readonly io: Server;
  readonly #logger: Logger;

  constructor({ config, logger }: { config: Config; logger: Logger }) {
    this.#logger = logger;
    this.io = new Server({
      path: REALTIME_PATH,
      serveClient: false,
      cors: { origin: config.CORS_ORIGINS, credentials: true },
    });
  }

  /** Sends `event` to every socket in `room`. Never throws: a failure is logged (the change has already happened). */
  emit(room: string, event: string, message: unknown): void {
    try {
      this.io.to(room).emit(event, message);
    } catch (error) {
      this.#logger.error({ err: error, room, event }, "Could not emit a real-time event");
    }
  }

  /** Serves Socket.IO on `server` at REALTIME_PATH: JWT handshake (anonymous allowed) and authorised `join`. */
  attach(server: HttpServer, handlers: RealtimeHandlers): void {
    const kinds = new Map(handlers.rooms.map((room) => [room.kind, room]));
    this.io.attach(server);

    this.io.use((socket, next) => {
      const token: unknown = socket.handshake.auth?.token;
      if (token === undefined || token === null || token === "") {
        (socket.data as SocketData).user = null;
        return next();
      }
      const refuse = () =>
        next(Object.assign(new Error("Your session has ended. Log in again."), { data: { code: RealtimeErrorCode.Unauthenticated } }));
      if (typeof token !== "string") return refuse();
      handlers.authenticate(token).then(
        (user) => {
          if (!user) return refuse();
          (socket.data as SocketData).user = user;
          next();
        },
        (error: unknown) => {
          this.#logger.error({ err: error }, "Could not authenticate a socket");
          next(new Error("Could not connect. Try again."));
        },
      );
    });

    this.io.on("connection", (socket: Socket) => {
      const user = (socket.data as SocketData).user;

      socket.on(RealtimeClientMessage.join, async (request: unknown, ack: unknown) => {
        const reply = typeof ack === "function" ? (ack as (answer: RoomAck) => void) : () => {};
        const room = this.#parseRoom(request, kinds);
        if (!room) return reply(refusal(RealtimeErrorCode.InvalidRoom, "Unknown room."));
        if (socket.rooms.has(room.name)) return reply({ ok: true });
        // socket.rooms always holds the socket's own id.
        if (socket.rooms.size - 1 >= MAX_ROOMS_PER_SOCKET) {
          return reply(refusal(RealtimeErrorCode.TooManyRooms, "Leave a room before joining another."));
        }
        try {
          const refused = await room.definition.authorize(user, room.id);
          if (refused === RealtimeErrorCode.RoomNotFound) return reply(refusal(refused, "There is no such room."));
          if (refused) return reply(refusal(refused, "You can't follow this room."));
          await socket.join(room.name);
          reply({ ok: true });
        } catch (error) {
          this.#logger.error({ err: error, room: room.name }, "Could not join a real-time room");
          reply(refusal(RealtimeErrorCode.RoomNotFound, "Could not join. Try again."));
        }
      });

      socket.on(RealtimeClientMessage.leave, async (request: unknown, ack: unknown) => {
        const reply = typeof ack === "function" ? (ack as (answer: RoomAck) => void) : () => {};
        const room = this.#parseRoom(request, kinds);
        if (!room) return reply(refusal(RealtimeErrorCode.InvalidRoom, "Unknown room."));
        await socket.leave(room.name);
        reply({ ok: true });
      });
    });
  }

  /**
   * Disconnects the signed-in sockets of ended sessions: those of session `sessionId`, or every one of
   * `userId`'s except `exceptSessionId`'s. Call when sessions are revoked (log out), so private rooms
   * (e.g. `user:<id>`) stop receiving. Never throws.
   */
  async disconnectSessions(match: { sessionId: string } | { userId: string; exceptSessionId?: string }): Promise<void> {
    try {
      for (const socket of await this.io.fetchSockets()) {
        const user = (socket.data as SocketData).user;
        if (!user) continue;
        const ended =
          "sessionId" in match
            ? user.sessionId === match.sessionId
            : user.id === match.userId && user.sessionId !== match.exceptSessionId;
        if (ended) socket.disconnect(true);
      }
    } catch (error) {
      this.#logger.error({ err: error }, "Could not disconnect the sockets of ended sessions");
    }
  }

  /** Disconnects every socket and stops serving (closes the HTTP server it is attached to). */
  close(): Promise<void> {
    return new Promise((resolve) => {
      this.io.close(() => resolve());
    });
  }

  #parseRoom(request: unknown, kinds: Map<string, RoomDefinition>) {
    const parsed = JoinRoomRequestSchema.safeParse(request);
    if (!parsed.success) return null;
    const name = parsed.data.room;
    const separator = name.indexOf(":");
    if (separator <= 0) return null;
    const definition = kinds.get(name.slice(0, separator));
    const id = name.slice(separator + 1);
    if (!definition || !id) return null;
    return { name, id, definition };
  }
}
