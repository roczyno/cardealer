import { describe, expect, it } from "vitest";
import { dryRunJudge, dryRunSubject, type DryRun } from "../src/dry-run.ts";
import { runEvals } from "../src/runner.ts";
import { askAboutCarSuite } from "../src/suites/ask-about-car.ts";
import { listingAssistantSuite } from "../src/suites/listing-assistant.ts";
import { naturalLanguageSearchSuite } from "../src/suites/natural-language-search.ts";
import { priceGuidanceSuite } from "../src/suites/price-guidance.ts";
import { THRESHOLDS } from "../src/thresholds.ts";
import type { EvalSuite } from "../src/types.ts";
import { defined } from "./defined.ts";

const dryRun = (kind: DryRun, suite: EvalSuite) =>
  runEvals({
    mode: kind === "oracle" ? "dry-run-oracle" : "dry-run-null",
    suites: [suite],
    subjectFor: dryRunSubject(kind),
    judge: dryRunJudge(kind),
    model: "claude-opus-5-5",
    judgeModel: null,
    thresholds: THRESHOLDS,
  });

// Every evaluation set, checked offline: its hand-written reference replies (the oracle) pass every check
// through the feature's real resolution, so the labels, graders and server rules agree; and a degenerate
// model (the null baseline) fails the thresholds, so the graders aren't too lenient.
describe.each([
  ["natural-language-search", naturalLanguageSearchSuite],
  ["price-guidance", priceGuidanceSuite],
  ["ask-about-car", askAboutCarSuite],
  ["listing-assistant", listingAssistantSuite],
])("%s evaluation set", (_name, suite) => {
  it("is passed by its reference replies on every gated check", async () => {
    const report = await dryRun("oracle", suite());

    // Checks without a threshold are diagnostics (e.g. numbers_grounded, which flags allowed arithmetic).
    const gated = THRESHOLDS[defined(report.suites[0]).name].metrics;
    const failing = report.trials.flatMap((trial) =>
      trial.checks
        .filter((check) => !check.pass && check.id in gated)
        .map((check) => `${trial.caseId}: ${check.id} (${check.detail})`),
    );
    expect(failing).toEqual([]);
    expect(report.errors).toEqual([]);
    expect(defined(report.suites[0]).scored).toBe(defined(report.suites[0]).cases);
  });

  it("fails its thresholds with a degenerate model", async () => {
    const report = await dryRun("null", suite());

    expect(report.errors).toEqual([]);
    expect(report.verdict).toBe("fail");
  });
});
