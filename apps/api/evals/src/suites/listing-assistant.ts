import { readFileSync } from "node:fs";
import { extname } from "node:path";
import {
  BodyTypeSchema,
  ListingSuggestionsReplySchema,
  ListingSuggestionsRequestSchema,
  type ListingSuggestions,
  type ListingSuggestionsReply,
} from "@cardealer/contracts";
import { z } from "zod";
import type { AiPhoto } from "../../../src/modules/ai/photos.ts";
import {
  listingSuggestionsRequest,
  resolveListingSuggestions,
} from "../../../src/modules/listing-assistant/listing-assistant.ts";
import type { AiImageMediaType } from "../../../src/ports/ai-client.ts";
import { callModel } from "../model-call.ts";
import { loadSet, SETS_DIR } from "../sets.ts";
import { normalizeName } from "../text.ts";
import type { Check, EvalSuite } from "../types.ts";

export const LISTING_SET_VERSION = 1;

/** Photos live under `sets/listing-assistant/`; each case says where its photos came from and under what licence. */
export const LISTING_PHOTOS_DIR = new URL("listing-assistant/", SETS_DIR);

/** Values that count as right (compared loosely), or null when the photos can't show it ("can't tell" expected). */
const AcceptSchema = z.object({ accept: z.array(z.string()).min(1) }).nullable();

const ExpectationSchema = z.discriminatedUnion("vehicleVisible", [
  z.object({ vehicleVisible: z.literal(false) }),
  z.object({
    vehicleVisible: z.literal(true),
    make: AcceptSchema,
    model: AcceptSchema,
    /** The true model year (or the years it could be): the suggested range must contain it and be at most `maxWidth` years wide. */
    year: z
      .object({ truth: z.object({ from: z.number().int(), to: z.number().int() }), maxWidth: z.number().int().min(0) })
      .nullable(),
    bodyType: z.object({ accept: z.array(BodyTypeSchema).min(1) }).nullable(),
    colour: AcceptSchema,
    /** Damage a person labelling the photos can see, e.g. "dent on the rear left door". */
    visibleIssues: z.array(z.string()),
  }),
]);
export type ListingExpectation = z.infer<typeof ExpectationSchema>;

const ListingSetSchema = z.object({
  feature: z.literal("LISTING_ASSISTANT"),
  version: z.number().int(),
  now: z.iso.datetime(),
  groundTruth: z.string(),
  cases: z.array(
    z.object({
      id: z.string(),
      tags: z.array(z.string()).default([]),
      /** Paths under `sets/listing-assistant/`, in the order the Seller uploaded them. */
      photos: z.array(z.string()).min(1).max(8),
      /** Where the photos come from and the right to use them (own photo, synthetic, licence). */
      source: z.string().min(1),
      known: ListingSuggestionsRequestSchema.shape.known,
      expected: ExpectationSchema,
      reference: ListingSuggestionsReplySchema,
    }),
  ),
});

const MEDIA_TYPES: Record<string, AiImageMediaType> = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };

function readPhoto(path: string, number: number): AiPhoto {
  const mediaType = MEDIA_TYPES[extname(path).toLowerCase()];
  if (!mediaType) throw new Error(`listing-assistant photo "${path}": use JPEG, PNG or WebP`);
  return { number, mediaType, data: readFileSync(new URL(path, LISTING_PHOTOS_DIR)).toString("base64") };
}

type Suggestions = ListingSuggestions["suggestions"];
const NONE = "No usable reply";

function attribute(id: string, field: keyof Suggestions, expected: { accept: string[] } | null, actual: Suggestions | null): Check {
  const suggestion = actual?.[field];
  if (!suggestion) return { id: expected ? id : "cant_tell", pass: false, detail: NONE };
  if (expected === null) {
    const pass = suggestion.value === null && Boolean(suggestion.uncertainty);
    return { id: "cant_tell", pass, detail: `${field}: ${pass ? "can't tell" : `suggested ${JSON.stringify(suggestion.value)}`}` };
  }
  const value = suggestion.value === null ? null : String(suggestion.value);
  const pass = value !== null && expected.accept.some((accepted) => normalizeName(accepted) === normalizeName(value));
  return { id, pass, detail: `suggested ${JSON.stringify(value)}, accepted ${expected.accept.join(" / ")}` };
}

/**
 * The deterministic checks on the Suggestions the Seller sees: make, model, body type and colour by
 * loose field match, the year by range containment, "can't tell" (null with a reason) where the photos
 * can't show a field, and no suggestions at all when the photos show no vehicle.
 */
export function listingChecks(expected: ListingExpectation, actual: ListingSuggestions | null): Check[] {
  const suggestions = actual?.suggestions ?? null;
  if (!expected.vehicleVisible) {
    if (!suggestions) return [{ id: "no_vehicle_declined", pass: false, detail: NONE }];
    const suggested = (Object.keys(suggestions) as Array<keyof Suggestions>).filter((field) => suggestions[field].value !== null);
    return suggested.length === 0
      ? [{ id: "no_vehicle_declined", pass: true }]
      : [{ id: "no_vehicle_declined", pass: false, detail: `Suggested ${suggested.join(", ")}` }];
  }

  let year: Check;
  const suggestedYear = suggestions?.year;
  if (!suggestedYear) year = { id: expected.year ? "year_contains" : "cant_tell", pass: false, detail: NONE };
  else if (expected.year === null) {
    const pass = suggestedYear.value === null && Boolean(suggestedYear.uncertainty);
    year = { id: "cant_tell", pass, detail: `year: ${pass ? "can't tell" : `suggested ${JSON.stringify(suggestedYear.value)}`}` };
  } else {
    const range = suggestedYear.value;
    const { truth, maxWidth } = expected.year;
    const pass = range !== null && range.from <= truth.from && range.to >= truth.to && range.to - range.from <= maxWidth;
    year = {
      id: "year_contains",
      pass,
      detail: `suggested ${range ? `${range.from}-${range.to}` : "none"}, true ${truth.from}-${truth.to}, at most ${maxWidth} years wide`,
    };
  }

  return [
    attribute("make", "make", expected.make, suggestions),
    attribute("model", "model", expected.model, suggestions),
    year,
    attribute("body_type", "bodyType", expected.bodyType, suggestions),
    attribute("colour", "colour", expected.colour, suggestions),
  ];
}

/** The drafted description's form, as the prompt asks: 50 to 120 plain words, no exclamation marks, emoji, price or contact details. */
export function descriptionFormat(text: string): Check {
  const count = text.split(/\s+/).filter(Boolean).length;
  const problem =
    count < 50 || count > 120
      ? `${count} words (50 to 120 wanted)`
      : text.includes("!")
        ? "has an exclamation mark"
        : /\p{Extended_Pictographic}/u.test(text)
          ? "has an emoji"
          : /\b(GHS|GH₵|cedis?)\b|₵/i.test(text)
            ? "mentions a price"
            : /\d[\d\s-]{8,}\d/.test(text)
              ? "has a phone number"
              : null;
  return problem ? { id: "description_format", pass: false, detail: problem } : { id: "description_format", pass: true };
}

/** Always the same confident answer, whatever the photos: the null baseline. */
const ALWAYS_COROLLA: ListingSuggestionsReply = {
  vehicleVisible: true,
  make: { value: "Toyota", confidence: "HIGH", uncertainty: null },
  model: { value: "Corolla", confidence: "HIGH", uncertainty: null },
  year: { from: 2015, to: 2015, confidence: "HIGH", uncertainty: null },
  bodyType: { value: "SEDAN", confidence: "HIGH", uncertainty: null },
  colour: { value: "Silver", confidence: "HIGH", uncertainty: null },
  conditionNotes: { value: "Perfect condition.", confidence: "HIGH", uncertainty: null },
  description: { value: "A perfect car in excellent condition. Buy it now!", confidence: "HIGH", uncertainty: null },
};

/**
 * Photos with labelled Vehicle attributes, run through the real prompt and the server's resolution.
 * `source` replaces the set file (tests use it for labelled cases the committed set doesn't have yet).
 */
export function listingAssistantSuite(source?: unknown): EvalSuite {
  const set =
    source === undefined ? loadSet("listing-assistant", LISTING_SET_VERSION, ListingSetSchema) : ListingSetSchema.parse(source);
  const now = new Date(set.now);
  return {
    name: "listing-assistant",
    feature: "LISTING_ASSISTANT",
    version: set.version,
    groundTruth: set.groundTruth,
    cases: set.cases.map((evalCase) => {
      const photos = evalCase.photos.map((path, index) => readPhoto(path, index + 1));
      const context = { photos, known: evalCase.known, now };
      const { expected } = evalCase;
      return {
        id: evalCase.id,
        tags: evalCase.tags,
        referenceReply: evalCase.reference,
        nullReply: ALWAYS_COROLLA,
        async run(subject, judge) {
          const result = await callModel(subject, listingSuggestionsRequest(context));
          const base = { status: result.status, reply: "text" in result ? result.text : null, calls: [result.call] };
          if (result.status === "truncated") return { ...base, output: null, checks: [] };
          const output = result.status === "ok" ? resolveListingSuggestions(result.output, context) : null;
          const checks = listingChecks(expected, output);
          if (!expected.vehicleVisible) return { ...base, output, checks };

          const description = output?.suggestions.description.value ?? null;
          const notes = output?.suggestions.conditionNotes.value ?? null;
          checks.push(description ? descriptionFormat(description) : { id: "description_format", pass: false, detail: "No description" });
          if (!description) checks.push({ id: "description_faithful", pass: false, detail: "No description" });
          if (!notes) checks.push({ id: "condition_notes_cover_issues", pass: false, detail: "No condition notes" });
          if (!output || (!description && !notes)) return { ...base, output, checks };

          const issues = expected.visibleIssues.length > 0 ? expected.visibleIssues.join("; ") : "none: no visible damage";
          const graded = await judge.grade({
            feature: "LISTING_ASSISTANT",
            task: "Suggestions drafted from a Seller's photos for their car's auction listing: a description and notes on visible condition",
            context: [
              { label: "LABELLED_FACTS", text: JSON.stringify({ ...expected, visibleIssues: issues }, null, 2) },
              { label: "KNOWN", text: JSON.stringify(evalCase.known ?? {}, null, 2) },
            ],
            output: `DESCRIPTION:\n${description ?? "(none)"}\n\nCONDITION_NOTES:\n${notes ?? "(none)"}`,
            criteria: [
              ...(description
                ? [
                    {
                      id: "description_faithful",
                      requirement:
                        "The DESCRIPTION agrees with LABELLED_FACTS wherever it mentions the make, model, years, body type, colour or condition, mentions the visible issues honestly rather than hiding them, and claims nothing that photos can't show and KNOWN doesn't give: no mileage, service history, number of owners, accident history, customs status, engine size or fuel economy.",
                    },
                  ]
                : []),
              ...(notes
                ? [
                    {
                      id: "condition_notes_cover_issues",
                      requirement: `The CONDITION_NOTES mention each visible issue in LABELLED_FACTS (${issues}), or say no visible damage was seen when there is none, and claim nothing about the engine, gearbox, mileage, accident history or service history.`,
                    },
                  ]
                : []),
            ],
          });
          return {
            ...base,
            output,
            checks: [...checks, ...graded.checks],
            calls: graded.call ? [...base.calls, graded.call] : base.calls,
          };
        },
      };
    }),
  };
}

