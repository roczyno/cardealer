/**
 * Runs the AI evaluation suites and writes a scored report. See evals/README.md.
 *
 *     node evals/cli.ts                              # every suite against Claude (needs ANTHROPIC_API_KEY)
 *     node evals/cli.ts --suite ask-about-car --reps 3
 *     node evals/cli.ts --model claude-sonnet-5-5    # measure a cheaper model on the same sets
 *     node evals/cli.ts --dry-run oracle             # offline: fake model, checks the harness and the sets
 *
 * Exit code: 0 every suite cleared its thresholds, 1 one didn't, 2 bad usage or no API key.
 */
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { AnthropicAiClient, CLAUDE_MODEL } from "../src/adapters/ai/anthropic-ai-client.ts";
import { dryRunJudge, dryRunSubject, type DryRun } from "./src/dry-run.ts";
import { modelJudge } from "./src/judge.ts";
import { toMarkdown, writeReport } from "./src/report.ts";
import { runEvals, type RunOptions } from "./src/runner.ts";
import { SUITE_NAMES, SUITES } from "./src/suites/index.ts";
import { THRESHOLDS } from "./src/thresholds.ts";
import type { SuiteName } from "./src/types.ts";

function usage(message: string): never {
  process.stderr.write(
    `${message}\n\nUsage: node evals/cli.ts [--suite <${SUITE_NAMES.join("|")}>]... [--case <id part>] [--reps n] ` +
      "[--concurrency n] [--model id] [--judge-model id] [--dry-run oracle|null] [--out dir]\n",
  );
  process.exit(2);
}

const { values } = parseArgs({
  options: {
    suite: { type: "string", multiple: true },
    case: { type: "string" },
    reps: { type: "string", default: "1" },
    concurrency: { type: "string", default: "4" },
    model: { type: "string", default: CLAUDE_MODEL },
    "judge-model": { type: "string", default: CLAUDE_MODEL },
    "dry-run": { type: "string" },
    out: { type: "string" },
  },
});

const names = (values.suite ?? SUITE_NAMES) as SuiteName[];
for (const name of names) if (!SUITE_NAMES.includes(name)) usage(`Unknown suite "${name}".`);
const reps = Number(values.reps);
const concurrency = Number(values.concurrency);
if (!Number.isInteger(reps) || reps < 1) usage("--reps must be a whole number from 1.");
if (!Number.isInteger(concurrency) || concurrency < 1) usage("--concurrency must be a whole number from 1.");
const dryRun = values["dry-run"];
if (dryRun !== undefined && dryRun !== "oracle" && dryRun !== "null") usage('--dry-run must be "oracle" or "null".');

const suites = names
  .map((name) => SUITES[name]())
  .map((suite) => ({ ...suite, cases: suite.cases.filter((evalCase) => !values.case || evalCase.id.includes(values.case)) }))
  .filter((suite) => suite.cases.length > 0);
if (suites.length === 0) usage(`No case matches "${values.case}".`);

let options: Pick<RunOptions, "mode" | "subjectFor" | "judge" | "judgeModel">;
if (dryRun) {
  const kind: DryRun = dryRun;
  options = {
    mode: kind === "oracle" ? "dry-run-oracle" : "dry-run-null",
    subjectFor: dryRunSubject(kind),
    judge: dryRunJudge(kind),
    judgeModel: null,
  };
} else {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    process.stderr.write(
      "ANTHROPIC_API_KEY is not set: the evaluation suites call Claude and need an API key. Set it in the environment " +
        "(or the repo-root .env), or run with --dry-run oracle to check the harness offline. Nothing was run.\n",
    );
    process.exit(2);
  }
  const timeoutMs = Number(process.env.AI_TIMEOUT_SECONDS ?? 120) * 1000;
  const subject = new AnthropicAiClient({ apiKey, timeoutMs, model: values.model });
  options = {
    mode: "live",
    subjectFor: () => subject,
    judge: modelJudge(new AnthropicAiClient({ apiKey, timeoutMs, model: values["judge-model"] })),
    judgeModel: values["judge-model"],
  };
}

const report = await runEvals({ ...options, suites, model: values.model, thresholds: THRESHOLDS, reps, concurrency });
const stamp = report.startedAt.replaceAll(":", "-").replace(/\.\d+Z$/, "Z");
const out = values.out ?? fileURLToPath(new URL(`reports/${stamp}-${report.mode}`, import.meta.url));
writeReport(out, report);
const markdown = toMarkdown(report);
process.stdout.write(`${markdown}\nReport written to ${out} (report.md, report.json)\n`);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
process.exit(report.verdict === "pass" ? 0 : 1);
