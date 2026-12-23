import { performance } from "node:perf_hooks";
import type { z } from "zod";
import type { AiClient } from "../../src/ports/ai-client.ts";
import { parseOutput, toCompletionRequest, type AiRequest } from "../../src/modules/ai/ai.ts";
import type { CallRecord } from "./types.ts";

/** How one call to the model under test ended. A thrown error (AI unreachable) is not a model result: it propagates. */
export type ModelResult<Output> =
  | { status: "ok"; output: Output; text: string; call: CallRecord }
  | { status: "refused"; category: string | null; call: CallRecord }
  | { status: "invalid_output"; text: string; issues: string[]; call: CallRecord }
  | { status: "truncated"; text: string; call: CallRecord };

/**
 * Sends a feature's request to the model exactly as the AI platform does (same rendering, schema,
 * effort and token cap), without the platform's quota, usage log and flags, and validates the reply
 * against the feature's output schema.
 */
export async function callModel<Output extends z.ZodType>(
  client: AiClient,
  request: AiRequest<Output>,
): Promise<ModelResult<z.output<Output>>> {
  const started = performance.now();
  const completion = await client.complete(toCompletionRequest(request));
  const call: CallRecord = {
    role: "subject",
    model: completion.model,
    usage: completion.usage,
    latencyMs: Math.round(performance.now() - started),
  };
  if (completion.stop === "refusal") return { status: "refused", category: completion.category, call };
  if (completion.stop === "max_tokens") return { status: "truncated", text: completion.text, call };
  const parsed = parseOutput(request.output, completion.text);
  if (!parsed) return { status: "invalid_output", text: completion.text, issues: ["The reply is not JSON"], call };
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`);
    return { status: "invalid_output", text: completion.text, issues, call };
  }
  return { status: "ok", output: parsed.data, text: completion.text, call };
}
