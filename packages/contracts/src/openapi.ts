import { OpenAPIRegistry, OpenApiGeneratorV31 } from "@asteasolutions/zod-to-openapi";
import { registerAccountPaths } from "./account.ts";
import { registerAiPaths } from "./ai.ts";
import { registerAuctionPaths } from "./auctions.ts";
import { registerAskAboutCarPaths } from "./ask-about-car.ts";
import { registerAuthPaths } from "./auth.ts";
import { registerBidPaths } from "./bids.ts";
import { registerBillingPaths } from "./billing.ts";
import { registerBrowsePaths } from "./browse.ts";
import { registerConversationPaths } from "./conversations.ts";
import { registerDashboardPaths } from "./dashboards.ts";
import { registerGooglePaths } from "./google.ts";
import { registerHealthPaths } from "./health.ts";
import { registerModerationPaths } from "./moderation.ts";
import { registerListingAssistantPaths } from "./listing-assistant.ts";
import { registerMyListPaths } from "./my-lists.ts";
import { registerNotificationPaths } from "./notifications.ts";
import { registerPasswordPaths } from "./passwords.ts";
import { registerPhotoPaths } from "./photos.ts";
import { registerPlanPaths } from "./plans.ts";
import { registerPriceGuidancePaths } from "./price-guidance.ts";
import { registerRatingPaths } from "./ratings.ts";
import { registerSalePaths } from "./sales.ts";
import { registerSearchPaths } from "./search.ts";
import { registerSessionPaths } from "./sessions.ts";
import { registerWatchlistPaths } from "./watchlist.ts";

/**
 * One line per feature module. Each module registers its own paths next to its schemas.
 * Schemas with `.meta({ id })` become reusable components automatically.
 */
const pathRegistrars: Array<(registry: OpenAPIRegistry) => void> = [
  registerHealthPaths,
  registerAuthPaths,
  registerSessionPaths,
  registerGooglePaths,
  registerAccountPaths,
  registerPasswordPaths,
  registerPhotoPaths,
  registerBrowsePaths,
  registerAuctionPaths,
  registerBidPaths,
  registerMyListPaths,
  registerPlanPaths,
  registerBillingPaths,
  registerSalePaths,
  registerConversationPaths,
  registerNotificationPaths,
  registerAiPaths,
  registerSearchPaths,
  registerRatingPaths,
  registerAskAboutCarPaths,
  registerModerationPaths,
  registerWatchlistPaths,
  registerPriceGuidancePaths,
  registerListingAssistantPaths,
  registerDashboardPaths,
];

export function buildOpenApiDocument() {
  const registry = new OpenAPIRegistry();
  for (const register of pathRegistrars) register(registry);
  return new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: "3.1.0",
    info: {
      title: "CarDealer API",
      version: "1.0.0",
      description:
        "Car auction marketplace API. Every error uses the ErrorResponse shape; every response carries X-Request-Id.",
    },
    servers: [{ url: "/" }],
  });
}
