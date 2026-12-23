import type { AiFeature } from "@cardealer/contracts";
import type { AiClient, AiUsage } from "../../src/ports/ai-client.ts";
import type { Judge } from "./judge.ts";

/**
 * One graded property of one output. `score` (0..1) is for partial credit, e.g. field-level F1; without
 * it the check counts 1 when it passes and 0 when it fails.
 */
export interface Check {
  id: string;
  pass: boolean;
  score?: number;
  /** Why it failed (or what was compared), for the report. */
  detail?: string;
}

/** One model call made during a trial: by the model under test or by the judge. */
export interface CallRecord {
  role: "subject" | "judge";
  /** The model that answered (a server-side refusal fallback may answer instead of the one asked for). */
  model: string;
  usage: AiUsage;
  latencyMs: number;
}

/**
 * How the model under test finished. Only `ok` (and, where the feature maps it, `refused`) produce an
 * output to grade; `truncated` is shown in the report but left out of the averages.
 */
export type SubjectStatus = "ok" | "refused" | "invalid_output" | "truncated";

/** One trial of one case: what the model replied, what the feature made of it, and the grades. */
export interface Trial {
  status: SubjectStatus;
  /** The raw reply text (JSON for a structured output), when there was one. */
  reply: string | null;
  /** The feature's final result, after its server-side resolution (null when there was none). */
  output: unknown;
  checks: Check[];
  calls: CallRecord[];
}

/** A case of an evaluation set, ready to run. Built by a suite, which keeps the typed data in closures. */
export interface EvalCase {
  id: string;
  tags: string[];
  /** One trial: call the model under test through `subject`, resolve the reply as the feature does, grade it. */
  run(subject: AiClient, judge: Judge): Promise<Trial>;
  /** A hand-written ideal reply: the dry run's "oracle" answers with it, so it must pass every check. */
  referenceReply: unknown;
  /** A degenerate reply (always the same answer): the dry run's "null baseline", which must fail the thresholds. */
  nullReply: unknown;
}

export type SuiteName = "natural-language-search" | "price-guidance" | "ask-about-car" | "listing-assistant";

export interface EvalSuite {
  name: SuiteName;
  feature: AiFeature;
  /** The version of the evaluation set (`sets/<name>.v<version>.json`). Scores from different versions aren't comparable. */
  version: number;
  /** Where the expected answers came from, as recorded in the set. */
  groundTruth: string;
  cases: EvalCase[];
}
