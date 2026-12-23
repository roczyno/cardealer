import type { AiClient } from "../../src/ports/ai-client.ts";
import { costMicroUsd, microUsdToUsd } from "../../src/modules/ai/pricing.ts";
import type { Judge } from "./judge.ts";
import type { MetricThreshold, Thresholds } from "./thresholds.ts";
import type { EvalCase, EvalSuite, SuiteName, Trial } from "./types.ts";

/** live: the real model and judge. The dry runs use the fake AI client and a scripted judge (no key, no cost). */
export type RunMode = "live" | "dry-run-oracle" | "dry-run-null";

export interface RunOptions {
  mode: RunMode;
  suites: EvalSuite[];
  /** The client that answers as the model under test, per case (the dry runs script one per case). */
  subjectFor(suite: EvalSuite, evalCase: EvalCase): AiClient;
  judge: Judge;
  /** The model asked for, to spot calls a different model answered. */
  model: string;
  judgeModel: string | null;
  thresholds: Thresholds;
  /** Trials per case (default 1). More reps narrow the confidence intervals. */
  reps?: number;
  /** Trials run at once (default 4). */
  concurrency?: number;
  /** Wall-clock ceiling per trial, whatever the connection does (default 10 minutes). */
  trialTimeoutMs?: number;
  clock?: () => Date;
}

export interface TrialRecord extends Trial {
  suite: SuiteName;
  caseId: string;
  rep: number;
  tags: string[];
}

/** A trial that produced nothing to grade: AI unreachable, the judge failed, or it timed out. Never scored as a model failure. */
export interface ErrorRecord {
  suite: SuiteName;
  caseId: string;
  rep: number;
  message: string;
}

export type MetricVerdict = "pass" | "fail" | "insufficient" | "info";

export interface MetricResult {
  id: string;
  /** Trials the metric was measured on. */
  n: number;
  /** Mean score, 0..1. */
  value: number;
  /** 95% Wilson interval of `value`. */
  low: number;
  high: number;
  threshold: MetricThreshold | null;
  verdict: MetricVerdict;
}

export interface SuiteReport {
  name: SuiteName;
  feature: string;
  version: number;
  groundTruth: string;
  cases: number;
  trials: number;
  /** Trials with a gradable result (not errored, not truncated). */
  scored: number;
  errors: number;
  truncated: number;
  metrics: MetricResult[];
  verdict: "pass" | "fail";
  /** Why the suite failed: metrics below their threshold, or too few trials scored. */
  failures: string[];
  /** Gated metrics that had too few trials to judge (not counted as failures). */
  warnings: string[];
}

export interface EvalReport {
  mode: RunMode;
  startedAt: string;
  finishedAt: string;
  model: string;
  judgeModel: string | null;
  reps: number;
  suites: SuiteReport[];
  trials: TrialRecord[];
  errors: ErrorRecord[];
  cost: { subjectUsd: number; judgeUsd: number };
  /** How many calls each model answered, by role: a model other than the one asked for means a fallback. */
  servedModels: Record<string, number>;
  verdict: "pass" | "fail";
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Trial timed out after ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Runs the tasks, at most `concurrency` at once. */
async function pool(tasks: Array<() => Promise<void>>, concurrency: number): Promise<void> {
  const queue = [...tasks];
  const worker = async () => {
    for (let task = queue.shift(); task; task = queue.shift()) await task();
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, worker));
}

/** 95% Wilson score interval for a proportion `value` measured on `n` trials. */
export function wilson(value: number, n: number): { low: number; high: number } {
  if (n === 0) return { low: 0, high: 1 };
  const z = 1.96;
  const denominator = 1 + (z * z) / n;
  const centre = (value + (z * z) / (2 * n)) / denominator;
  const half = (z * Math.sqrt((value * (1 - value)) / n + (z * z) / (4 * n * n))) / denominator;
  return { low: Math.max(0, centre - half), high: Math.min(1, centre + half) };
}

const round = (value: number) => Math.round(value * 1000) / 1000;

function metric(id: string, scores: number[], threshold: MetricThreshold | null): MetricResult {
  const n = scores.length;
  const value = n === 0 ? 0 : scores.reduce((sum, score) => sum + score, 0) / n;
  const { low, high } = wilson(value, n);
  let verdict: MetricVerdict = "info";
  if (threshold) {
    if (n === 0 || n < (threshold.minTrials ?? 1)) verdict = "insufficient";
    else if ((threshold.min !== undefined && value < threshold.min) || (threshold.max !== undefined && value > threshold.max)) verdict = "fail";
    else verdict = "pass";
  }
  return { id, n, value: round(value), low: round(low), high: round(high), threshold, verdict };
}

function summarise(suite: EvalSuite, reps: number, trials: TrialRecord[], errors: ErrorRecord[], thresholds: Thresholds): SuiteReport {
  const own = thresholds[suite.name];
  const scored = trials.filter((trial) => trial.status !== "truncated");
  const checkIds = [...new Set(scored.flatMap((trial) => trial.checks.map((check) => check.id)))];
  const metrics = [
    metric(
      "case_pass",
      scored.map((trial) => (trial.checks.length > 0 && trial.checks.every((check) => check.pass) ? 1 : 0)),
      own.metrics.case_pass ?? null,
    ),
    ...checkIds.map((id) =>
      metric(
        id,
        scored.flatMap((trial) => trial.checks.filter((check) => check.id === id).map((check) => check.score ?? (check.pass ? 1 : 0))),
        own.metrics[id] ?? null,
      ),
    ),
    metric("refusal_rate", scored.map((trial) => (trial.status === "refused" ? 1 : 0)), own.metrics.refusal_rate ?? null),
    metric("invalid_output_rate", scored.map((trial) => (trial.status === "invalid_output" ? 1 : 0)), own.metrics.invalid_output_rate ?? null),
  ];
  // A gated metric no trial measured is reported, so a renamed check can't silently stop gating.
  for (const [id, threshold] of Object.entries(own.metrics)) {
    if (!metrics.some((result) => result.id === id)) metrics.push(metric(id, [], threshold));
  }

  const planned = suite.cases.length * reps;
  const failures = metrics
    .filter((result) => result.verdict === "fail")
    .map((result) => `${result.id} ${formatValue(result.value)} is outside ${formatThreshold(result.threshold)}`);
  if (planned > 0 && scored.length / planned < own.minScoredShare) {
    failures.push(`only ${scored.length} of ${planned} trials could be scored (at least ${Math.round(own.minScoredShare * 100)}% needed)`);
  }
  const warnings = metrics
    .filter((result) => result.verdict === "insufficient")
    .map((result) => `${result.id}: ${result.n} trial(s), at least ${result.threshold?.minTrials ?? 1} needed to gate it`);

  return {
    name: suite.name,
    feature: suite.feature,
    version: suite.version,
    groundTruth: suite.groundTruth,
    cases: suite.cases.length,
    trials: planned,
    scored: scored.length,
    errors: errors.length,
    truncated: trials.length - scored.length,
    metrics,
    verdict: failures.length === 0 ? "pass" : "fail",
    failures,
    warnings,
  };
}

export const formatValue = (value: number) => `${(value * 100).toFixed(1)}%`;
export function formatThreshold(threshold: MetricThreshold | null): string {
  if (!threshold) return "-";
  const parts = [threshold.min !== undefined && `>= ${formatValue(threshold.min)}`, threshold.max !== undefined && `<= ${formatValue(threshold.max)}`];
  return parts.filter(Boolean).join(" and ");
}

/** Runs every case of every suite `reps` times, grades each trial, and scores the suites against the thresholds. */
export async function runEvals(options: RunOptions): Promise<EvalReport> {
  const clock = options.clock ?? (() => new Date());
  const reps = options.reps ?? 1;
  const startedAt = clock().toISOString();
  const trials: TrialRecord[] = [];
  const errors: ErrorRecord[] = [];

  const tasks = options.suites.flatMap((suite) =>
    suite.cases.flatMap((evalCase) =>
      Array.from({ length: reps }, (_, rep) => async () => {
        const identity = { suite: suite.name, caseId: evalCase.id, rep: rep + 1 };
        try {
          const trial = await withTimeout(evalCase.run(options.subjectFor(suite, evalCase), options.judge), options.trialTimeoutMs ?? 600_000);
          trials.push({ ...identity, tags: evalCase.tags, ...trial });
        } catch (error) {
          errors.push({ ...identity, message: error instanceof Error ? error.message : String(error) });
        }
      }),
    ),
  );
  await pool(tasks, options.concurrency ?? 4);

  const order = (a: { suite: string; caseId: string; rep: number }, b: typeof a) =>
    a.suite.localeCompare(b.suite) || a.caseId.localeCompare(b.caseId) || a.rep - b.rep;
  trials.sort(order);
  errors.sort(order);

  const suites = options.suites.map((suite) =>
    summarise(
      suite,
      reps,
      trials.filter((trial) => trial.suite === suite.name),
      errors.filter((error) => error.suite === suite.name),
      options.thresholds,
    ),
  );

  const calls = trials.flatMap((trial) => trial.calls);
  const cost = (role: "subject" | "judge") =>
    microUsdToUsd(calls.filter((call) => call.role === role).reduce((sum, call) => sum + costMicroUsd(call.model, call.usage), 0));
  const servedModels: Record<string, number> = {};
  for (const call of calls) servedModels[`${call.role}:${call.model}`] = (servedModels[`${call.role}:${call.model}`] ?? 0) + 1;

  return {
    mode: options.mode,
    startedAt,
    finishedAt: clock().toISOString(),
    model: options.model,
    judgeModel: options.judgeModel,
    reps,
    suites,
    trials,
    errors,
    cost: { subjectUsd: cost("subject"), judgeUsd: cost("judge") },
    servedModels,
    verdict: suites.every((suite) => suite.verdict === "pass") ? "pass" : "fail",
  };
}
