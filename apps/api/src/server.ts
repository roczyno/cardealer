import { createServer as createHttpServer, type Server } from "node:http";
import { createApp } from "./app.ts";
import type { Dependencies } from "./container.ts";
import { sessionService } from "./modules/auth/sessions.ts";
import { roomDefinitions } from "./realtime/rooms.ts";

/**
 * The HTTP server: the Express app, plus Socket.IO (at REALTIME_PATH) on the same port. Sockets
 * authenticate with the same access tokens and sessions as REST. Does not listen.
 */
export function createServer(deps: Dependencies): Server {
  const server = createHttpServer(createApp(deps));
  const sessions = sessionService(deps);
  deps.realtime.attach(server, {
    authenticate: (token) => sessions.authenticate(token),
    rooms: roomDefinitions(deps),
  });
  return server;
}
