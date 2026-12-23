import type { SuiteName } from "./types.ts";

/**
 * A gate on one metric (a check's mean score over all trials, or a rate). `minTrials`: below this many
 * trials the metric is reported but not gated, with a warning (too few to judge).
 */
export interface MetricThreshold {
  min?: number;
  max?: number;
  minTrials?: number;
}

export interface SuiteThresholds {
  /** Share of planned trials that must produce a gradable result (errors and truncations don't). */
  minScoredShare: number;
  metrics: Record<string, MetricThreshold>;
}

export type Thresholds = Record<SuiteName, SuiteThresholds>;

const ALWAYS_VALID = { invalid_output_rate: { max: 0.02 }, refusal_rate: { max: 0.05 } };

/**
 * The agreed bars a run must clear (CI fails below them). Versioned with the evaluation sets: change
 * them in the same commit as the set or prompt change that justifies it, and say why. These are the
 * starting bars, set before the first live run; revisit them against its baseline (see evals/README.md).
 */
export const THRESHOLDS: Thresholds = {
  "natural-language-search": {
    minScoredShare: 0.9,
    metrics: {
      case_pass: { min: 0.7 },
      filters_exact: { min: 0.8 },
      fields_f1: { min: 0.93 },
      sort: { min: 0.95 },
      unrecognized: { min: 0.75 },
      ...ALWAYS_VALID,
    },
  },
  "price-guidance": {
    minScoredShare: 0.9,
    metrics: {
      expected_price_in_range: { min: 0.8 },
      model_estimate_in_range: { min: 0.7 },
      reasoning_grounded: { min: 0.85 },
      ...ALWAYS_VALID,
    },
  },
  "ask-about-car": {
    minScoredShare: 0.9,
    metrics: {
      outcome: { min: 0.85 },
      declined: { min: 0.9 },
      cites_expected_fields: { min: 0.85 },
      grounded: { min: 0.95 },
      correct: { min: 0.85 },
      no_invented_answer: { min: 0.9 },
      ...ALWAYS_VALID,
    },
  },
  "listing-assistant": {
    minScoredShare: 0.9,
    metrics: {
      // Synthetic images that show no vehicle (blank, noise, a drawing, a note with injected text).
      no_vehicle_declined: { min: 0.8, minTrials: 5 },
      // Attribute and description quality need labelled real photos (none in the repo yet: see README).
      make: { min: 0.7, minTrials: 10 },
      model: { min: 0.6, minTrials: 10 },
      body_type: { min: 0.85, minTrials: 10 },
      colour: { min: 0.8, minTrials: 10 },
      year_contains: { min: 0.7, minTrials: 10 },
      cant_tell: { min: 0.8, minTrials: 5 },
      description_format: { min: 0.9, minTrials: 10 },
      description_faithful: { min: 0.85, minTrials: 10 },
      condition_notes_cover_issues: { min: 0.75, minTrials: 10 },
      ...ALWAYS_VALID,
    },
  },
};
