import { FakeAiClient } from "../../src/adapters/ai/fake-ai-client.ts";
import type { AiClient } from "../../src/ports/ai-client.ts";
import { scriptedJudge, type Judge } from "./judge.ts";
import type { EvalCase } from "./types.ts";

/**
 * The offline dry runs, with the fake AI client (no key, no cost). They test the harness and the eval
 * sets, never a model: "oracle" answers every case with its hand-written reference reply and a judge
 * that passes everything, so every check must pass (the labels, the graders and the feature's
 * resolution agree); "null" answers with a degenerate reply and a judge that fails everything, so the
 * thresholds must fail (the graders aren't too lenient).
 */
export type DryRun = "oracle" | "null";

export function dryRunSubject(kind: DryRun): (suite: unknown, evalCase: EvalCase) => AiClient {
  return (_suite, evalCase) => new FakeAiClient().replyWith(kind === "oracle" ? evalCase.referenceReply : evalCase.nullReply);
}

export const dryRunJudge = (kind: DryRun): Judge => scriptedJudge(kind === "oracle");
