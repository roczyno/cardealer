import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import type { Dependencies } from "./container.ts";
import { errorHandler, notFoundHandler } from "./http/error-handler.ts";
import { requestContext } from "./http/request-context.ts";
import { requestLogger } from "./http/request-logger.ts";
import { docsRoutes } from "./modules/docs/docs.routes.ts";
import { healthRoutes } from "./modules/health/health.routes.ts";
import { testingRoutes } from "./modules/testing/testing.routes.ts";

/** Builds the Express app from its dependencies. Does not listen. */
export function createApp(deps: Dependencies): Express {
  const app = express();
  app.use(requestContext);
  app.use(requestLogger(deps.logger));
  app.use(helmet());
  app.use(
    cors({
      origin: deps.config.CORS_ORIGINS,
      credentials: true,
      exposedHeaders: ["X-Request-Id"],
    }),
  );
  app.use(express.json({ limit: "100kb" }));

  const api = express.Router();
  api.use(docsRoutes());
  api.use(healthRoutes(deps));
  if (deps.config.NODE_ENV === "test") api.use("/__test__", testingRoutes(deps));
  app.use("/api/v1", api);

  app.use(notFoundHandler);
  app.use(errorHandler(deps.logger));
  return app;
}
