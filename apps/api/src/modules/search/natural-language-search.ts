import {
  AuctionFiltersSchema,
  BodyTypeSchema,
  FuelTypeSchema,
  SearchQueryParseSchema,
  TransmissionSchema,
  type AuctionFilters,
  type GhanaRegion,
  type SearchInterpretation,
  type SearchQueryParse,
} from "@cardealer/contracts";
import type { Dependencies } from "../../container.ts";
import { aiPlatform, instructions, userWritten, type AiRequest } from "../ai/ai.ts";
import { endingRange } from "./ending-periods.ts";
import { PLACE_LIST, regionOfPlace } from "./places.ts";

/**
 * Fixed instructions for NATURAL_LANGUAGE_SEARCH. A constant (cached): the query and today's date go in
 * the input. The eval suite (#39) grades replies to this prompt against expected filter objects.
 */
export const NATURAL_LANGUAGE_SEARCH_SYSTEM = `Your task: turn a buyer's search for cars at auction, written the way people talk, into structured search filters. The query is inside <user_data label="query"> tags. Reply only in the given JSON shape.

## Filters you can set (field "filters"; leave out every field the query doesn't mention)
- q: words to look for in the listing's make, model, title and description. Use it for concrete things a listing would mention that no other filter covers, such as a colour ("red"), a feature ("sunroof", "leather seats") or a history ("one owner", "accident free"). Keep the buyer's words, joined by spaces.
- make, model: the manufacturer and model, spelled the standard way ("Toyota", "Mercedes-Benz", "Land Cruiser"), even if the query abbreviates or misspells them ("benz" -> "Mercedes-Benz", "corola" -> "Corolla"). A model alone implies its make ("Camry" -> make "Toyota", model "Camry").
- yearMin, yearMax: model year range, inclusive. "2015 or newer" -> yearMin 2015; "2010s" -> 2010 to 2019; "less than 5 years old" -> yearMin = this year - 5 (today's date is given in the input).
- priceMin, priceMax: price in PESEWAS (1 Ghana cedi, GHS, = 100 pesewas). Prices in a query are in Ghana cedis unless it says otherwise: "under 80k" or "below GHS 80,000" -> priceMax 8000000; "between 50 and 100 thousand" -> priceMin 5000000, priceMax 10000000; "1.2m" -> 120000000. "k" means thousand and "m" million. Prices in another currency (dollars, euros) can't be converted: put those words in "unrecognized".
- mileageMin, mileageMax: in kilometres. "low mileage" -> mileageMax 50000; "under 100k km" -> mileageMax 100000. Miles: multiply by 1.609 and round.
- transmission: any of ${TransmissionSchema.options.join(", ")}. "auto" / "automatic" -> AUTOMATIC; "manual" / "stick" -> MANUAL.
- fuelType: any of ${FuelTypeSchema.options.join(", ")}. "gas" in Ghana means LPG only when it clearly refers to gas cylinders/LPG; "gasoline" -> PETROL; "EV" / "electric" -> ELECTRIC.
- bodyType: any of ${BodyTypeSchema.options.join(", ")}. "4x4", "jeep" and "crossover" -> SUV; "pickup", "pick-up", "double cabin" -> PICKUP; "trotro" / "sprinter bus" -> MINIBUS; "estate" -> WAGON; "saloon" -> SEDAN; "lorry" / "tipper" -> TRUCK. "family car" alone is too vague: put it in "unrecognized".
- status: any of SCHEDULED (not started yet), ACTIVE (open for bids now), CLOSED (finished). Only when the query is about this ("live now" -> ACTIVE, "coming soon" -> SCHEDULED, "sold" / "ended" -> CLOSED).

## Places (field "places")
List every Ghanaian city, town or region the query mentions, using the spelling from these lists (correct misspellings, e.g. "Kumasy" -> "Kumasi"). "near Accra", "in Accra" and "around Accra" all give "Accra". The server finds the region. A place that is not in Ghana, or not in these lists, goes in "unrecognized" instead.
${PLACE_LIST}

## When it ends (field "ending")
If the query says when the auction should end, set "ending" (otherwise null). "phrase" is the query's words for it; "period" is one of:
- TODAY ("ending today", "closing tonight"), TOMORROW, THIS_WEEK ("ending this week", "before the weekend is over"), THIS_WEEKEND, NEXT_WEEK, THIS_MONTH
- WITHIN_HOURS with "amount" = hours ("ending in the next 3 hours", "ending soon" = 24), WITHIN_DAYS with "amount" = days ("ending in 2 days")
"amount" is null for every period except WITHIN_HOURS and WITHIN_DAYS. Don't work out dates yourself: the server does.

## Order (field "sort")
Set only if the query asks for an order: ENDING_SOONEST ("ending soonest"), NEWEST ("newest listings", "just listed"), PRICE_ASC ("cheapest first"), PRICE_DESC ("most expensive first"). Otherwise null. "cheap" alone is not an order and not a price: put it in "unrecognized".

## What you couldn't understand (field "unrecognized")
Nothing in the query may be silently dropped. Every part of it that you did not turn into a filter, a place, an ending or an order goes in "unrecognized", in the query's own words: vague or subjective wishes ("good deal", "reliable", "for my wife"), things no filter covers ("7 seater", "with warranty"), places outside Ghana, foreign currencies, and anything you can't make sense of (typos you can't resolve, random characters). Filler words that carry no meaning ("I want", "show me", "a", "cars", "please") are not unrecognized: leave them out. If the whole query makes no sense, set no filters and put the whole query in "unrecognized".
Never guess: when a part is ambiguous, leave the filter out and put the words in "unrecognized".

## Examples
Query: "automatic SUV under 80k near Accra ending this week"
Reply: {"filters":{"transmission":["AUTOMATIC"],"bodyType":["SUV"],"priceMax":8000000},"places":["Accra"],"ending":{"phrase":"ending this week","period":"THIS_WEEK","amount":null},"sort":null,"unrecognized":[]}

Query: "red toyota corolla 2015-2018 in kumasi or takoradi, manual, cheapest first"
Reply: {"filters":{"q":"red","make":"Toyota","model":"Corolla","yearMin":2015,"yearMax":2018,"transmission":["MANUAL"]},"places":["Kumasi","Sekondi-Takoradi"],"ending":null,"sort":"PRICE_ASC","unrecognized":[]}

Query: "reliable diesel pickup or 4x4 for the farm, max $10,000, ending in 2 days"
Reply: {"filters":{"fuelType":["DIESEL"],"bodyType":["PICKUP","SUV"]},"places":[],"ending":{"phrase":"ending in 2 days","period":"WITHIN_DAYS","amount":2},"sort":null,"unrecognized":["reliable","for the farm","max $10,000"]}

Query: "asdf qwerty"
Reply: {"filters":{},"places":[],"ending":null,"sort":null,"unrecognized":["asdf qwerty"]}`;

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Today's date as the model reads it, for "less than 5 years old" and the like. */
function today(now: Date): string {
  return `Today is ${WEEKDAYS[now.getUTCDay()]} ${now.toISOString().slice(0, 10)} (Ghana time).`;
}

/**
 * The model request for one query: the fixed system prompt, today's date, and the query as user data.
 * Exported so the eval suite can send exactly what the route sends.
 */
export function searchQueryRequest(query: string, now: Date): AiRequest<typeof SearchQueryParseSchema> {
  return {
    feature: "NATURAL_LANGUAGE_SEARCH",
    system: NATURAL_LANGUAGE_SEARCH_SYSTEM,
    input: [instructions(today(now)), instructions("Turn this search into filters:"), userWritten("query", query)],
    output: SearchQueryParseSchema,
  };
}

/**
 * Turns the model's reply into browse filters on the server's terms: places become regions (from the
 * region and city lists) and the ending phrase becomes an end-time range on the clock. Anything that
 * can't be resolved joins `unrecognized`. Pure, so the eval suite can grade the final filter object.
 */
export function resolveSearchQuery(
  parsed: SearchQueryParse,
  now: Date,
): Pick<SearchInterpretation, "filters" | "sort" | "unrecognized"> {
  const unrecognized = [...parsed.unrecognized];
  const filters: AuctionFilters = { ...parsed.filters };

  const regions = new Set<GhanaRegion>();
  for (const place of parsed.places) {
    const region = regionOfPlace(place);
    if (region) regions.add(region);
    else unrecognized.push(place);
  }
  if (regions.size > 0) filters.region = [...regions];

  if (parsed.ending) {
    const range = endingRange(parsed.ending.period, parsed.ending.amount, now);
    if (range) {
      if (range.from) filters.endsFrom = range.from.toISOString();
      filters.endsBy = range.by.toISOString();
      // An end time to come means it is still open, unless the query asked for a status itself.
      filters.status ??= ["SCHEDULED", "ACTIVE"];
    } else {
      unrecognized.push(parsed.ending.phrase);
    }
  }

  return {
    filters: AuctionFiltersSchema.parse(filters),
    sort: parsed.sort,
    unrecognized: [...new Set(unrecognized.map((part) => part.trim()).filter(Boolean))],
  };
}

/** Natural-language search for one user: one AI call (counts against their quota), then resolution. */
export async function interpretSearch(deps: Dependencies, userId: string, query: string): Promise<SearchInterpretation> {
  const now = deps.clock.now();
  const parsed = await aiPlatform(deps).run(userId, searchQueryRequest(query, now));
  return { query, ...resolveSearchQuery(parsed, now), serverTime: now.toISOString() };
}
