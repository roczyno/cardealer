import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import { FAKE_PAYSTACK_PATH, FakePaystack } from "./adapters/payments/fake-paystack.ts";
import { fakePaystackRoutes } from "./adapters/payments/fake-paystack-routes.ts";
import { InMemoryStorage, inMemoryStorageRoutes } from "./adapters/storage/in-memory-storage.ts";
import { IN_MEMORY_STORAGE_PATH, type Dependencies } from "./container.ts";
import { errorHandler, notFoundHandler } from "./http/error-handler.ts";
import { requestContext } from "./http/request-context.ts";
import { requestLogger } from "./http/request-logger.ts";
import { accountRoutes } from "./modules/account/account.routes.ts";
import { aiRoutes } from "./modules/ai/ai.routes.ts";
import { moderationRoutes } from "./modules/moderation/moderation.routes.ts";
import { askAboutCarRoutes } from "./modules/ask-about-car/ask-about-car.routes.ts";
import { listingAssistantRoutes } from "./modules/listing-assistant/listing-assistant.routes.ts";
import { auctionRoutes } from "./modules/auctions/auctions.routes.ts";
import { bidRoutes } from "./modules/bids/bids.routes.ts";
import { billingRoutes, PAYSTACK_WEBHOOK_PATH } from "./modules/billing/billing.routes.ts";
import { conversationRoutes } from "./modules/conversations/conversations.routes.ts";
import { authRoutes } from "./modules/auth/auth.routes.ts";
import { dashboardRoutes } from "./modules/dashboards/dashboards.routes.ts";
import { docsRoutes } from "./modules/docs/docs.routes.ts";
import { healthRoutes } from "./modules/health/health.routes.ts";
import { ratingRoutes } from "./modules/ratings/ratings.routes.ts";
import { myListRoutes } from "./modules/my-lists/my-lists.routes.ts";
import { watchlistRoutes } from "./modules/watchlist/watchlist.routes.ts";
import { notificationRoutes } from "./modules/notifications/notifications.routes.ts";
import { photoRoutes } from "./modules/photos/photos.routes.ts";
import { planRoutes } from "./modules/plans/plans.routes.ts";
import { saleRoutes } from "./modules/sales/sales.routes.ts";
import { priceGuidanceRoutes } from "./modules/price-guidance/price-guidance.routes.ts";
import { searchRoutes } from "./modules/search/search.routes.ts";
import { testingRoutes } from "./modules/testing/testing.routes.ts";

/** Builds the Express app from its dependencies. Does not listen. */
export function createApp(deps: Dependencies): Express {
  const app = express();
  // Behind TRUST_PROXY proxies, req.ip is the client address from X-Forwarded-For (used for rate limits).
  app.set("trust proxy", deps.config.TRUST_PROXY);
  app.use(requestContext);
  app.use(requestLogger(deps.logger));
  app.use(helmet());
  app.use(
    cors({
      origin: deps.config.CORS_ORIGINS,
      credentials: true,
      exposedHeaders: ["X-Request-Id", "Retry-After"],
    }),
  );
  // Paystack signs the webhook's exact bytes: keep them raw (express.json then leaves the body alone).
  app.use(PAYSTACK_WEBHOOK_PATH, express.raw({ type: () => true, limit: "1mb" }));
  app.use(express.json({ limit: "100kb" }));

  const api = express.Router();
  api.use(docsRoutes());
  api.use(healthRoutes(deps));
  api.use(authRoutes(deps));
  api.use(accountRoutes(deps));
  api.use(photoRoutes(deps));
  api.use(auctionRoutes(deps));
  api.use(bidRoutes(deps));
  api.use(myListRoutes(deps));
  api.use(watchlistRoutes(deps));
  api.use(dashboardRoutes(deps));
  api.use(planRoutes(deps));
  api.use(billingRoutes(deps));
  api.use(saleRoutes(deps));
  api.use(ratingRoutes(deps));
  api.use(conversationRoutes(deps));
  api.use(notificationRoutes(deps));
  api.use(aiRoutes(deps));
  api.use(searchRoutes(deps));
  api.use(askAboutCarRoutes(deps));
  api.use(moderationRoutes(deps));
  api.use(priceGuidanceRoutes(deps));
  api.use(listingAssistantRoutes(deps));
  if (deps.config.NODE_ENV === "test") api.use("/__test__", testingRoutes(deps));
  app.use("/api/v1", api);
  // Without a Paystack key the API also plays Paystack's checkout page (never in production).
  if (deps.payments instanceof FakePaystack) app.use(FAKE_PAYSTACK_PATH, fakePaystackRoutes(deps, deps.payments));
  // Without R2 the API plays the storage service itself, so presigned uploads work end to end.
  if (deps.storage instanceof InMemoryStorage) app.use(IN_MEMORY_STORAGE_PATH, inMemoryStorageRoutes(deps.storage));

  app.use(notFoundHandler);
  app.use(errorHandler(deps.logger));
  return app;
}
