import { REALTIME_PATH, RealtimeClientMessage, RealtimeErrorCode, type RoomAck } from "@cardealer/contracts";
import { io, type Socket } from "socket.io-client";
import { apiBaseUrl, getAccessToken, getSession, refreshSession, subscribeToSession } from "@/auth/session";

// One Socket.IO connection per tab, shared by every component that follows a room (spec 2.5,
// ADR-0003). It connects when the first room is followed and disconnects shortly after the last is
// left. The access token is sent at every (re)connect; anonymous sockets may follow public rooms.
// Server-side rooms do not survive a reconnect, so every followed room is joined again each time the
// socket connects, and its followers are told (`onJoined`) so they can catch up on what they missed.

export interface RoomFollower {
  /** Called after every successful join: the first one and each one after a reconnect. Refetch here. */
  onJoined?: () => void;
  /** The server refused the room (e.g. no such Auction). */
  onRefused?: (ack: Extract<RoomAck, { ok: false }>) => void;
}

const followers = new Map<string, Set<RoomFollower>>();
let socket: Socket | null = null;
let idleTimer: ReturnType<typeof setTimeout> | undefined;
let connectedAs: string | null = null;
/** Handshakes refused for the token since the last successful connect (stops a refresh loop). */
let refusedHandshakes = 0;

const sessionUserId = () => {
  const session = getSession();
  return session.status === "signed-in" ? session.user.id : null;
};

function joinRoom(active: Socket, room: string) {
  active.emit(RealtimeClientMessage.join, { room }, (ack: RoomAck) => {
    for (const follower of followers.get(room) ?? []) {
      if (ack.ok) follower.onJoined?.();
      else follower.onRefused?.(ack);
    }
  });
}

function ensureSocket(): Socket {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = undefined;
  if (socket) return socket;

  const created = io(apiBaseUrl || undefined, {
    path: REALTIME_PATH,
    withCredentials: true,
    // Called at every (re)connect, so a reconnect always carries the latest access token.
    auth: (send) => {
      connectedAs = sessionUserId();
      const token = getAccessToken();
      send(token ? { token } : {});
    },
  });
  created.on("connect", () => {
    refusedHandshakes = 0;
    for (const room of followers.keys()) joinRoom(created, room);
  });
  created.on("connect_error", (error: Error & { data?: { code?: string } }) => {
    // The server refused the handshake, so Socket.IO won't retry by itself. An expired token: renew
    // the session (or, if that fails, fall back to anonymous) and connect again.
    if (created.active || error.data?.code !== RealtimeErrorCode.Unauthenticated) return;
    if (++refusedHandshakes > 2) return;
    void refreshSession().then(() => {
      if (socket === created) created.connect();
    });
  });
  created.on("disconnect", (reason) => {
    // The server ends a logged-out session's sockets and Socket.IO won't reconnect by itself: connect
    // again (with a fresh token, or anonymously) so public rooms carry on.
    if (reason === "io server disconnect" && socket === created && followers.size > 0) created.connect();
  });
  socket = created;
  return created;
}

// Logging in or out changes who the socket is: reconnect so the server sees the new identity.
subscribeToSession(() => {
  if (!socket || sessionUserId() === connectedAs || getSession().status === "loading") return;
  socket.disconnect().connect();
});

/** Follows `room` (e.g. `RealtimeRoom.auction(id)`) until the returned function is called. */
export function followRoom(room: string, follower: RoomFollower = {}): () => void {
  const active = ensureSocket();
  let roomFollowers = followers.get(room);
  if (!roomFollowers) {
    roomFollowers = new Set();
    followers.set(room, roomFollowers);
  }
  roomFollowers.add(follower);
  if (active.connected) joinRoom(active, room);
  // Otherwise the "connect" handler joins it.

  return () => {
    roomFollowers.delete(follower);
    if (roomFollowers.size > 0) return;
    followers.delete(room);
    if (active.connected) active.emit(RealtimeClientMessage.leave, { room });
    if (followers.size === 0) {
      // A short grace period, so moving between pages (or StrictMode's remount) keeps the connection.
      idleTimer = setTimeout(() => {
        if (followers.size > 0 || socket !== active) return;
        active.disconnect();
        socket = null;
      }, 5_000);
    }
  };
}

/** The shared socket, to listen for events: `realtimeSocket().on("BID_PLACED", ...)`. Follow a room first. */
export function realtimeSocket(): Socket {
  return ensureSocket();
}
