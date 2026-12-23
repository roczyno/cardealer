import {
  AuctionFiltersSchema,
  AuctionSortSchema,
  SearchQueryParseSchema,
  type AuctionFilters,
  type SearchInterpretation,
} from "@cardealer/contracts";
import { z } from "zod";
import { resolveSearchQuery, searchQueryRequest } from "../../../src/modules/search/natural-language-search.ts";
import { callModel } from "../model-call.ts";
import { loadSet } from "../sets.ts";
import { matchPhrases, normalizeName, words } from "../text.ts";
import type { Check, EvalSuite } from "../types.ts";

export const SEARCH_SET_VERSION = 1;

const ExpectationSchema = z.object({
  filters: AuctionFiltersSchema,
  sort: AuctionSortSchema.nullable(),
  unrecognized: z.array(z.string()),
});
export type SearchExpectation = z.infer<typeof ExpectationSchema>;

const SearchSetSchema = z.object({
  feature: z.literal("NATURAL_LANGUAGE_SEARCH"),
  version: z.number().int(),
  /** The clock every query is resolved against ("ending this week"), so expected filters are fixed. */
  now: z.iso.datetime(),
  groundTruth: z.string(),
  cases: z.array(
    z.object({
      id: z.string(),
      query: z.string().min(1),
      tags: z.array(z.string()).default([]),
      expected: ExpectationSchema,
      /** An ideal model reply, hand-written: the dry run's oracle. */
      reference: SearchQueryParseSchema,
    }),
  ),
});

type Resolved = Pick<SearchInterpretation, "filters" | "sort" | "unrecognized">;
type FilterKey = keyof AuctionFilters;

/** Whether one filter's value matches: names loosely, `q` as a set of words, lists as sets, times as instants. */
function sameFilter(key: FilterKey, expected: unknown, actual: unknown): boolean {
  if (expected === undefined || actual === undefined) return expected === actual;
  if (key === "make" || key === "model") return normalizeName(String(expected)) === normalizeName(String(actual));
  if (key === "q") {
    const a = new Set(words(String(expected), true));
    const b = new Set(words(String(actual), true));
    return a.size === b.size && [...a].every((word) => b.has(word));
  }
  if (key === "endsFrom" || key === "endsBy") return new Date(String(expected)).getTime() === new Date(String(actual)).getTime();
  if (Array.isArray(expected) && Array.isArray(actual)) {
    const a = new Set(expected as unknown[]);
    const b = new Set(actual as unknown[]);
    return a.size === b.size && [...a].every((value) => b.has(value));
  }
  return expected === actual;
}

const definedKeys = (filters: AuctionFilters) =>
  (Object.keys(filters) as FilterKey[]).filter((key) => filters[key] !== undefined);

/**
 * Grades the final search (after the server resolved places and times) against the expected one:
 * exact match of the whole filter object, field-level F1 (partial credit), the sort, and the
 * "not understood" parts (nothing dropped, nothing invented). Null = no usable reply: every check fails.
 */
export function gradeSearch(expected: SearchExpectation, actual: Resolved | null): Check[] {
  if (!actual) {
    const detail = "No usable reply";
    return ["filters_exact", "fields_f1", "sort", "unrecognized"].map((id) => ({ id, pass: false, score: 0, detail }));
  }
  const expectedKeys = definedKeys(expected.filters);
  const actualKeys = definedKeys(actual.filters);
  const keys = [...new Set([...expectedKeys, ...actualKeys])].sort();
  const wrong = keys.filter((key) => !sameFilter(key, expected.filters[key], actual.filters[key]));
  const right = actualKeys.filter((key) => !wrong.includes(key)).length;
  const precision = actualKeys.length === 0 ? (expectedKeys.length === 0 ? 1 : 0) : right / actualKeys.length;
  const recall = expectedKeys.length === 0 ? (actualKeys.length === 0 ? 1 : 0) : right / expectedKeys.length;
  const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
  const mismatches = wrong
    .map((key) => `${key}: expected ${JSON.stringify(expected.filters[key])}, got ${JSON.stringify(actual.filters[key])}`)
    .join("; ");
  const phrases = matchPhrases(expected.unrecognized, actual.unrecognized);

  return [
    { id: "filters_exact", pass: wrong.length === 0, ...(wrong.length > 0 && { detail: mismatches }) },
    { id: "fields_f1", pass: f1 === 1, score: f1, ...(wrong.length > 0 && { detail: mismatches }) },
    {
      id: "sort",
      pass: expected.sort === actual.sort,
      ...(expected.sort !== actual.sort && { detail: `expected ${expected.sort}, got ${actual.sort}` }),
    },
    {
      id: "unrecognized",
      pass: phrases.missing.length === 0 && phrases.unexpected.length === 0,
      ...((phrases.missing.length > 0 || phrases.unexpected.length > 0) && {
        detail: `missing ${JSON.stringify(phrases.missing)}, unexpected ${JSON.stringify(phrases.unexpected)}`,
      }),
    },
  ];
}

/** Queries with expected filter objects, run through the real prompt and the server's resolution. */
export function naturalLanguageSearchSuite(): EvalSuite {
  const set = loadSet("natural-language-search", SEARCH_SET_VERSION, SearchSetSchema);
  const now = new Date(set.now);
  return {
    name: "natural-language-search",
    feature: "NATURAL_LANGUAGE_SEARCH",
    version: set.version,
    groundTruth: set.groundTruth,
    cases: set.cases.map((evalCase) => ({
      id: evalCase.id,
      tags: evalCase.tags,
      referenceReply: evalCase.reference,
      nullReply: { filters: {}, places: [], ending: null, sort: null, unrecognized: [evalCase.query] },
      async run(subject) {
        const result = await callModel(subject, searchQueryRequest(evalCase.query, now));
        const output = result.status === "ok" ? resolveSearchQuery(result.output, now) : null;
        return {
          status: result.status,
          reply: "text" in result ? result.text : null,
          output,
          checks: result.status === "truncated" ? [] : gradeSearch(evalCase.expected, output),
          calls: [result.call],
        };
      },
    })),
  };
}
