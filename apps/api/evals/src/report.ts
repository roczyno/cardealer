import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { formatThreshold, formatValue, type EvalReport, type MetricResult } from "./runner.ts";

const MODE_TEXT: Record<EvalReport["mode"], string> = {
  live: "live",
  "dry-run-oracle": "DRY RUN (oracle)",
  "dry-run-null": "DRY RUN (null baseline)",
};

const VERDICT_TEXT: Record<MetricResult["verdict"], string> = {
  pass: "pass",
  fail: "**FAIL**",
  insufficient: "not gated (too few trials)",
  info: "info",
};

const usd = (value: number) => `$${value.toFixed(4)}`;
const cell = (text: string) => text.replaceAll("|", "\\|").replaceAll("\n", " ");

/** The scored report as Markdown: a summary per suite (metrics against thresholds) and the failing trials. */
export function toMarkdown(report: EvalReport, maxFailures = 25): string {
  const lines = [`# AI evaluation report: ${report.verdict === "pass" ? "PASS" : "FAIL"}`, ""];
  if (report.mode !== "live") {
    lines.push(
      "> **Dry run**: the fake AI client answered and a scripted judge graded. These numbers check the harness and",
      "> the evaluation sets (oracle: every gated check must pass; null baseline: the thresholds must fail). They say",
      "> nothing about model quality.",
      "",
    );
  }
  const served = Object.entries(report.servedModels).map(([key, count]) => `${key} ${count}`);
  lines.push(
    `- Mode: ${MODE_TEXT[report.mode]}`,
    `- Model under test: \`${report.model}\`; judge: ${report.judgeModel ? `\`${report.judgeModel}\`` : "scripted (no model)"}`,
    `- Trials per case: ${report.reps}`,
    `- Run: ${report.startedAt} to ${report.finishedAt}`,
    report.mode === "live"
      ? `- Cost from recorded usage: model under test ${usd(report.cost.subjectUsd)}, judge ${usd(report.cost.judgeUsd)}`
      : "- Cost: not measured (the fake client's usage is made up)",
    `- Calls answered, by role and model: ${served.join(", ") || "none"}`,
    "",
  );

  for (const suite of report.suites) {
    lines.push(
      `## ${suite.name}: ${suite.verdict === "pass" ? "pass" : "**FAIL**"}`,
      "",
      `Set v${suite.version}, ${suite.cases} cases, ${suite.trials} trials: ${suite.scored} scored, ${suite.truncated} truncated, ${suite.errors} errors.`,
      "",
      `Ground truth: ${suite.groundTruth}`,
      "",
      "| Metric | Value | 95% CI | Trials | Threshold | Result |",
      "| --- | --- | --- | --- | --- | --- |",
      ...suite.metrics.map(
        (metric) =>
          metric.n === 0
            ? `| ${metric.id} | - | - | 0 | ${formatThreshold(metric.threshold)} | ${VERDICT_TEXT[metric.verdict]} |`
            : `| ${metric.id} | ${formatValue(metric.value)} | ${formatValue(metric.low)} to ${formatValue(metric.high)} | ${metric.n} | ${formatThreshold(metric.threshold)} | ${VERDICT_TEXT[metric.verdict]} |`,
      ),
      "",
    );
    for (const failure of suite.failures) lines.push(`- Failed: ${failure}`);
    for (const warning of suite.warnings) lines.push(`- Not gated: ${warning}`);
    if (suite.failures.length > 0 || suite.warnings.length > 0) lines.push("");

    const failing = report.trials
      .filter((trial) => trial.suite === suite.name)
      .flatMap((trial) =>
        trial.status === "truncated"
          ? [`| ${trial.caseId} #${trial.rep} | (truncated) | hit the output token limit |`]
          : trial.checks
              .filter((check) => !check.pass)
              .map((check) => `| ${trial.caseId} #${trial.rep} | ${check.id} | ${cell(check.detail ?? "")} |`),
      );
    if (failing.length > 0) {
      lines.push(
        "<details><summary>Failed checks</summary>",
        "",
        "| Case | Check | Detail |",
        "| --- | --- | --- |",
        ...failing.slice(0, maxFailures),
      );
      if (failing.length > maxFailures) lines.push(`| ... | ${failing.length - maxFailures} more in report.json | |`);
      lines.push("", "</details>", "");
    }
    const errors = report.errors.filter((error) => error.suite === suite.name);
    if (errors.length > 0) {
      lines.push("Errors (not scored):", "", ...errors.map((error) => `- ${error.caseId} #${error.rep}: ${error.message}`), "");
    }
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

/** Writes `report.json` (every trial: reply, final output, checks, calls) and `report.md` to `dir`. */
export function writeReport(dir: string, report: EvalReport): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(join(dir, "report.md"), toMarkdown(report));
}
