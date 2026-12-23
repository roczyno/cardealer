import type { EvalSuite, SuiteName } from "../types.ts";
import { askAboutCarSuite } from "./ask-about-car.ts";
import { listingAssistantSuite } from "./listing-assistant.ts";
import { naturalLanguageSearchSuite } from "./natural-language-search.ts";
import { priceGuidanceSuite } from "./price-guidance.ts";

/** Every suite, by name: one per AI feature. */
export const SUITES: Record<SuiteName, () => EvalSuite> = {
  "listing-assistant": () => listingAssistantSuite(),
  "natural-language-search": naturalLanguageSearchSuite,
  "price-guidance": priceGuidanceSuite,
  "ask-about-car": askAboutCarSuite,
};

export const SUITE_NAMES = Object.keys(SUITES) as SuiteName[];
