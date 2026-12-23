import type { AddressInfo } from "node:net";
import { REALTIME_PATH, RealtimeClientMessage, type RoomAck } from "@cardealer/contracts";
import { io, type Socket } from "socket.io-client";
import { afterEach } from "vitest";
import { createServer } from "../../src/server.ts";
import type { createTestApp } from "./test-app.ts";

type TestApp = ReturnType<typeof createTestApp>;

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

/**
 * Starts the app's real HTTP + Socket.IO server on a free port (closed after the test) and returns its
 * origin. REST calls can keep going through `app.http`: both share the app's dependencies.
 */
export async function listen(app: TestApp): Promise<string> {
  const server = createServer(app.deps);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(() => app.deps.realtime.close());
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

export interface ConnectOptions {
  /** An access token for the handshake; omit for an anonymous socket. */
  token?: string;
}

/** Connects a real socket.io-client (WebSocket only); resolves once connected, rejects on a refused handshake. */
export function connect(origin: string, options: ConnectOptions = {}): Promise<Socket> {
  const socket = io(origin, {
    path: REALTIME_PATH,
    transports: ["websocket"],
    reconnection: false,
    forceNew: true,
    auth: options.token ? { token: options.token } : {},
  });
  cleanups.push(() => {
    socket.disconnect();
  });
  return new Promise((resolve, reject) => {
    socket.once("connect", () => resolve(socket));
    socket.once("connect_error", reject);
  });
}

/** Sends `join` for `room` and returns the acknowledgement. */
export function join(socket: Socket, room: string): Promise<RoomAck> {
  return socket.timeout(2000).emitWithAck(RealtimeClientMessage.join, { room }) as Promise<RoomAck>;
}

/** Sends `leave` for `room` and returns the acknowledgement. */
export function leave(socket: Socket, room: string): Promise<RoomAck> {
  return socket.timeout(2000).emitWithAck(RealtimeClientMessage.leave, { room }) as Promise<RoomAck>;
}

/**
 * Records every event the socket receives, in order. `next()` waits for the next one not yet taken,
 * so "nothing was sent" is checked by sending something else afterwards and seeing it come first.
 */
export function record(socket: Socket) {
  const received: Array<{ event: string; message: unknown }> = [];
  const waiters: Array<() => void> = [];
  let taken = 0;
  socket.onAny((event: string, message: unknown) => {
    received.push({ event, message });
    for (const wake of waiters.splice(0)) wake();
  });
  return {
    received,
    async next(timeoutMs = 2000): Promise<{ event: string; message: unknown }> {
      const deadline = Date.now() + timeoutMs;
      while (received.length <= taken) {
        const left = deadline - Date.now();
        if (left <= 0) throw new Error(`No event within ${timeoutMs} ms (received: ${JSON.stringify(received.map((r) => r.event))})`);
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, left);
          waiters.push(() => {
            clearTimeout(timer);
            resolve();
          });
        });
      }
      const event = received[taken++];
      if (!event) throw new Error("unreachable: an event was received");
      return event;
    },
  };
}
