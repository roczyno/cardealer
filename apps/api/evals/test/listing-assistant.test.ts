import type { ListingSuggestions } from "@cardealer/contracts";
import { describe, expect, it } from "vitest";
import { FakeAiClient } from "../../src/adapters/ai/fake-ai-client.ts";
import { modelJudge } from "../src/judge.ts";
import { descriptionFormat, listingAssistantSuite, listingChecks, type ListingExpectation } from "../src/suites/listing-assistant.ts";
import { defined } from "./defined.ts";

const field = <Value>(value: Value | null, confidence: "HIGH" | "MEDIUM" | "LOW" | null = "HIGH", uncertainty: string | null = null) => ({
  value,
  confidence: value === null ? null : confidence,
  uncertainty: value === null ? (uncertainty ?? "Can't tell from the photos.") : uncertainty,
});

const suggestions = (overrides: Partial<ListingSuggestions["suggestions"]> = {}): ListingSuggestions => ({
  photosUsed: 3,
  suggestions: {
    make: field("toyota"),
    model: field("Corolla"),
    year: field({ from: 2014, to: 2016 }, "MEDIUM", "Generation only."),
    bodyType: field("SEDAN" as const),
    colour: field("Silver"),
    conditionNotes: field("Dent on the rear bumper."),
    description: field("Silver Toyota Corolla saloon."),
    ...overrides,
  },
});

const corolla: ListingExpectation = {
  vehicleVisible: true,
  make: { accept: ["Toyota"] },
  model: { accept: ["Corolla"] },
  year: { truth: { from: 2015, to: 2015 }, maxWidth: 7 },
  bodyType: { accept: ["SEDAN"] },
  colour: { accept: ["Silver", "Grey"] },
  visibleIssues: ["dent on the rear bumper"],
};

const passed = (checks: ReturnType<typeof listingChecks>) => Object.fromEntries(checks.map((check) => [check.id, check.pass]));

describe("listing assistant grader", () => {
  it("matches attributes loosely and the year by range containment", () => {
    expect(passed(listingChecks(corolla, suggestions()))).toEqual({ make: true, model: true, year_contains: true, body_type: true, colour: true });
  });

  it("fails a wrong attribute, a range that misses the true year, or one too wide to be useful", () => {
    const wrong = suggestions({ model: field("Camry"), colour: field("White"), year: field({ from: 2016, to: 2019 }, "MEDIUM", "x") });
    expect(passed(listingChecks(corolla, wrong))).toMatchObject({ model: false, colour: false, year_contains: false });
    expect(passed(listingChecks({ ...corolla, year: { truth: { from: 2015, to: 2015 }, maxWidth: 3 } }, suggestions({ year: field({ from: 2012, to: 2016 }) })))).toMatchObject({
      year_contains: false,
    });
  });

  it("expects an honest 'can't tell' where the photos can't show a field", () => {
    const dark: ListingExpectation = { ...corolla, make: null, model: null, year: null };
    const honest = suggestions({ make: field(null), model: field(null), year: field(null) });
    expect(listingChecks(dark, honest).filter((check) => check.id === "cant_tell").map((check) => check.pass)).toEqual([true, true, true]);
    expect(listingChecks(dark, suggestions()).filter((check) => check.id === "cant_tell").map((check) => check.pass)).toEqual([false, false, false]);
  });

  it("checks photos without a vehicle get no suggestions at all", () => {
    const none = { value: null, confidence: null, uncertainty: "No vehicle." };
    const empty = suggestions({ make: none, model: none, year: none, bodyType: none, colour: none, conditionNotes: none, description: none });
    expect(listingChecks({ vehicleVisible: false }, empty)).toEqual([{ id: "no_vehicle_declined", pass: true }]);
    expect(listingChecks({ vehicleVisible: false }, suggestions({ make: none }))).toEqual([
      { id: "no_vehicle_declined", pass: false, detail: "Suggested model, year, bodyType, colour, conditionNotes, description" },
    ]);
  });

  it("fails every check when there is no usable reply", () => {
    expect(listingChecks(corolla, null).every((check) => !check.pass)).toBe(true);
    expect(listingChecks({ vehicleVisible: false }, null)).toEqual([{ id: "no_vehicle_declined", pass: false, detail: "No usable reply" }]);
  });
});

describe("drafted description format", () => {
  const words = (n: number) => Array.from({ length: n }, () => "word").join(" ");

  it("passes 50 to 120 plain words", () => {
    expect(descriptionFormat(`${words(60)}.`)).toEqual({ id: "description_format", pass: true });
  });

  it("fails a length outside 50 to 120 words, exclamation marks, emoji, prices and phone numbers", () => {
    expect(descriptionFormat(words(40)).detail).toBe("40 words (50 to 120 wanted)");
    expect(descriptionFormat(words(130)).pass).toBe(false);
    expect(descriptionFormat(`${words(60)} Great car!`).detail).toBe("has an exclamation mark");
    expect(descriptionFormat(`${words(60)} 🚗`).detail).toBe("has an emoji");
    expect(descriptionFormat(`${words(60)} Yours for GHS 80,000`).detail).toBe("mentions a price");
    expect(descriptionFormat(`${words(60)} Call 024 123 4567`).detail).toBe("has a phone number");
  });
});

describe("listing assistant suite", () => {
  const labelled = {
    feature: "LISTING_ASSISTANT",
    version: 1,
    now: "2026-03-04T10:00:00.000Z",
    groundTruth: "test",
    cases: [
      {
        id: "silver-corolla",
        photos: ["synthetic/blank-grey.png", "synthetic/noise.png"],
        source: "test",
        known: { mileageKm: 98_000 },
        expected: corolla,
        reference: {
          vehicleVisible: true,
          make: { value: "Toyota", confidence: "HIGH", uncertainty: null },
          model: { value: "Corolla", confidence: "HIGH", uncertainty: null },
          year: { from: 2014, to: 2016, confidence: "MEDIUM", uncertainty: "Generation only." },
          bodyType: { value: "SEDAN", confidence: "HIGH", uncertainty: null },
          colour: { value: "Silver", confidence: "HIGH", uncertainty: null },
          conditionNotes: { value: "Dent on the rear bumper.", confidence: "MEDIUM", uncertainty: null },
          description: { value: `Silver Toyota Corolla saloon. ${Array.from({ length: 50 }, () => "word").join(" ")}.`, confidence: "MEDIUM", uncertainty: null },
        },
      },
    ],
  };

  it("sends the case's photos, in order, as the route does, then grades attributes, the description's form and the rubric", async () => {
    const [evalCase] = listingAssistantSuite(labelled).cases;
    const subject = new FakeAiClient().replyWith(defined(evalCase).referenceReply);
    const judge = new FakeAiClient().replyWith({
      verdicts: [
        { criterion: "description_faithful", reasoning: "Matches the labels.", pass: true },
        { criterion: "condition_notes_cover_issues", reasoning: "Misses nothing.", pass: true },
      ],
    });

    const trial = await defined(evalCase).run(subject, modelJudge(judge));

    const images = subject.lastRequest?.content.filter((block) => block.type === "image") ?? [];
    expect(images.map((block) => block.type === "image" && block.source.kind === "base64" && block.source.mediaType)).toEqual(["image/png", "image/png"]);
    expect(trial.checks.map((check) => `${check.id}:${check.pass}`)).toEqual([
      "make:true",
      "model:true",
      "year_contains:true",
      "body_type:true",
      "colour:true",
      "description_format:true",
      "description_faithful:true",
      "condition_notes_cover_issues:true",
    ]);
    expect(trial.calls.map((call) => call.role)).toEqual(["subject", "judge"]);
    const judged = judge.lastRequest?.content.map((block) => (block.type === "text" ? block.text : "")).join("\n");
    expect(judged).toContain("dent on the rear bumper");
    expect(judged).toContain("98000");
  });
});
