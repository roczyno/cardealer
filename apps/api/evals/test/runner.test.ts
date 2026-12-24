import { describe, expect, it } from "vitest";
import { FakeAiClient } from "../../src/adapters/ai/fake-ai-client.ts";
import { dryRunJudge, dryRunSubject, type DryRun } from "../src/dry-run.ts";
import { runEvals } from "../src/runner.ts";
import { naturalLanguageSearchSuite } from "../src/suites/natural-language-search.ts";
import { THRESHOLDS } from "../src/thresholds.ts";
import type { EvalSuite } from "../src/types.ts";
import { defined } from "./defined.ts";

const dryRun = (kind: DryRun, suites: EvalSuite[]) =>
  runEvals({
    mode: kind === "oracle" ? "dry-run-oracle" : "dry-run-null",
    suites,
    subjectFor: dryRunSubject(kind),
    judge: dryRunJudge(kind),
    model: "claude-opus-5-5",
    judgeModel: null,
    thresholds: THRESHOLDS,
  });

describe("eval runner", () => {
  it("scores a suite: every reference reply passes every check of its case", async () => {
    const report = await dryRun("oracle", [naturalLanguageSearchSuite()]);

    const failing = report.trials.filter((trial) => !trial.checks.every((check) => check.pass));
    expect(failing.map((trial) => ({ id: trial.caseId, checks: trial.checks.filter((check) => !check.pass) }))).toEqual([]);
    expect(report.errors).toEqual([]);
    expect(report.verdict).toBe("pass");
    const [search] = report.suites;
    expect(search).toMatchObject({ name: "natural-language-search", version: 1, scored: defined(search).cases, failures: [] });
    expect(defined(search).metrics.find((metric) => metric.id === "case_pass")).toMatchObject({ value: 1, verdict: "pass" });
    expect(report.servedModels).toEqual({ "subject:claude-opus-5-5": defined(search).cases });
  });

  it("fails the thresholds with a degenerate model (the graders aren't too lenient)", async () => {
    const report = await dryRun("null", [naturalLanguageSearchSuite()]);

    expect(report.verdict).toBe("fail");
    expect(defined(report.suites[0]).failures.join("\n")).toMatch(/case_pass/);
  });

  it("records a trial that produced nothing to grade as an error, not a model failure, and gates on completeness", async () => {
    const suite = naturalLanguageSearchSuite();
    const report = await runEvals({
      mode: "live",
      suites: [suite],
      subjectFor: (_suite, evalCase) =>
        evalCase.id === defined(suite.cases[0]).id ? new FakeAiClient().fail() : new FakeAiClient().replyWith(evalCase.referenceReply),
      judge: dryRunJudge("oracle"),
      model: "claude-opus-5-5",
      judgeModel: null,
      thresholds: { ...THRESHOLDS, "natural-language-search": { ...THRESHOLDS["natural-language-search"], minScoredShare: 1 } },
    });

    expect(report.errors).toEqual([{ suite: "natural-language-search", caseId: defined(suite.cases[0]).id, rep: 1, message: "fake AI client: service unavailable" }]);
    expect(report.suites[0]).toMatchObject({ errors: 1, scored: suite.cases.length - 1, verdict: "fail" });
    expect(defined(report.suites[0]).failures).toEqual([`only ${suite.cases.length - 1} of ${suite.cases.length} trials could be scored (at least 100% needed)`]);
    expect(defined(report.suites[0]).metrics.find((metric) => metric.id === "case_pass")?.value).toBe(1);
  });

  it("counts refusals, invalid and truncated replies separately; truncated replies stay out of the averages", async () => {
    const suite = { ...naturalLanguageSearchSuite() };
    suite.cases = suite.cases.slice(0, 4);
    const scripts = [
      (ai: FakeAiClient) => ai.refuse("cyber"),
      (ai: FakeAiClient) => ai.replyWithText("not json"),
      (ai: FakeAiClient) => ai.truncate(),
      (ai: FakeAiClient, reply: unknown) => ai.replyWith(reply),
    ];
    const report = await runEvals({
      mode: "live",
      suites: [suite],
      subjectFor: (_suite, evalCase) => defined(scripts[suite.cases.indexOf(evalCase)])(new FakeAiClient(), evalCase.referenceReply),
      judge: dryRunJudge("oracle"),
      model: "claude-opus-5-5",
      judgeModel: null,
      thresholds: THRESHOLDS,
    });

    const metrics = Object.fromEntries(defined(report.suites[0]).metrics.map((metric) => [metric.id, metric]));
    expect(report.suites[0]).toMatchObject({ scored: 3, truncated: 1 });
    expect(metrics.refusal_rate).toMatchObject({ n: 3, value: 0.333, verdict: "fail" });
    expect(metrics.invalid_output_rate).toMatchObject({ n: 3, value: 0.333 });
    expect(metrics.case_pass).toMatchObject({ n: 3, value: 0.333 });
    expect(report.trials.map((trial) => trial.status).sort()).toEqual(["invalid_output", "ok", "refused", "truncated"]);
  });

  it("runs every case `reps` times and reports cost by role from the recorded usage", async () => {
    const suite = { ...naturalLanguageSearchSuite() };
    suite.cases = suite.cases.slice(0, 2);
    const report = await runEvals({
      mode: "dry-run-oracle",
      suites: [suite],
      subjectFor: dryRunSubject("oracle"),
      judge: dryRunJudge("oracle"),
      model: "claude-opus-5-5",
      judgeModel: null,
      thresholds: THRESHOLDS,
      reps: 3,
    });

    expect(report.trials.map((trial) => `${trial.caseId}#${trial.rep}`)).toHaveLength(6);
    // The fake reports 1,000 input and 200 output tokens per call: $0.008 at Opus 5.5 prices.
    expect(report.cost).toEqual({ subjectUsd: 0.048, judgeUsd: 0 });
  });
});
