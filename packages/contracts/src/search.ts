import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { aiFeatureResponses } from "./ai.ts";
import { AuctionFiltersSchema, AuctionSortSchema } from "./browse.ts";
import { ErrorResponseSchema } from "./errors.ts";
import { jsonContent } from "./http.ts";
import { bearerSecurity, verifiedOnlyResponses } from "./sessions.ts";

export const MAX_SEARCH_QUERY_LENGTH = 300;

export const InterpretSearchRequestSchema = z
  .object({
    query: z
      .string()
      .trim()
      .min(1, "Type what you are looking for")
      .max(MAX_SEARCH_QUERY_LENGTH)
      .meta({ example: "automatic SUV under 80k near Accra ending this week" }),
  })
  .meta({ id: "InterpretSearchRequest" });
export type InterpretSearchRequest = z.infer<typeof InterpretSearchRequestSchema>;

/**
 * How a natural-language search was understood: the browse filters it stands for (run them with
 * `GET /auctions`), a sort if it asked for one, and every part that couldn't be turned into a filter.
 */
export const SearchInterpretationSchema = z
  .object({
    query: z.string().meta({ description: "The query as it was interpreted (trimmed)" }),
    filters: AuctionFiltersSchema,
    sort: AuctionSortSchema.nullable().meta({ description: "The order the query asked for, if any" }),
    unrecognized: z.array(z.string()).meta({
      description: "Parts of the query that could not be turned into filters, in the query's own words. Show them.",
      example: ["good for a family of seven"],
    }),
    serverTime: z.iso.datetime().meta({ description: "The clock relative phrases (\"ending this week\") were resolved against" }),
  })
  .meta({ id: "SearchInterpretation" });
export type SearchInterpretation = z.infer<typeof SearchInterpretationSchema>;

/**
 * When an Auction should end, as the query put it ("ending this week"). The server turns it into an
 * end-time range (`endsFrom` / `endsBy`) on its own clock, in Ghana time (UTC); weeks run Monday to Sunday.
 */
export const EndingPeriodSchema = z.enum([
  "TODAY",
  "TOMORROW",
  "THIS_WEEK",
  "THIS_WEEKEND",
  "NEXT_WEEK",
  "THIS_MONTH",
  "WITHIN_HOURS",
  "WITHIN_DAYS",
]);
export type EndingPeriod = z.infer<typeof EndingPeriodSchema>;

/**
 * The model's structured reply for natural-language search (not an HTTP shape). The filters are the
 * browse filters minus the ones the server resolves itself: `region` (from `places`, against the
 * region and city lists) and `endsFrom` / `endsBy` (from `ending`, against the server clock).
 */
export const SearchQueryParseSchema = z.object({
  filters: AuctionFiltersSchema.omit({ region: true, endsFrom: true, endsBy: true }),
  places: z
    .array(z.string())
    .describe("Ghanaian cities, towns or regions the query mentions, spelled as in the lists given"),
  ending: z
    .object({
      phrase: z.string().describe("The query's words for when it should end, e.g. \"ending this week\""),
      period: EndingPeriodSchema,
      amount: z
        .number()
        .int()
        .min(1)
        .nullable()
        .describe("For WITHIN_HOURS / WITHIN_DAYS: how many hours or days. Otherwise null."),
    })
    .nullable(),
  sort: AuctionSortSchema.nullable(),
  unrecognized: z.array(z.string()).describe("Parts of the query that fit no filter, in the query's own words"),
});
export type SearchQueryParse = z.infer<typeof SearchQueryParseSchema>;

export function registerSearchPaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: "post",
    path: "/api/v1/search/interpretations",
    operationId: "interpretSearch",
    tags: ["Auctions", "AI"],
    summary: "Turn a natural-language search into browse filters",
    description:
      "AI feature NATURAL_LANGUAGE_SEARCH (counts against the daily AI quota). Reads a query such as " +
      "\"automatic SUV under 80k near Accra ending this week\" and returns the `AuctionFilters` it stands for, " +
      "with places resolved to regions and relative times resolved on the server's clock. Nothing is dropped " +
      "silently: words that fit no filter come back in `unrecognized`. Run the filters with `GET /auctions`.",
    security: bearerSecurity,
    request: { body: { content: { "application/json": { schema: InterpretSearchRequestSchema } } } },
    responses: {
      200: jsonContent(SearchInterpretationSchema, "How the query was understood"),
      400: jsonContent(ErrorResponseSchema, "VALIDATION_FAILED"),
      ...aiFeatureResponses,
      ...verifiedOnlyResponses,
    },
  });
}
