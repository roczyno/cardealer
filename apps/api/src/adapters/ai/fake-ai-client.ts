import type { AiFeature } from "@cardealer/contracts";
import type { AiClient, AiCompletion, AiCompletionRequest, AiUsage } from "../../ports/ai-client.ts";

/** Usage the fake reports unless a script says otherwise: 1,000 input and 200 output tokens. */
export const FAKE_USAGE: AiUsage = {
  inputTokens: 1_000,
  outputTokens: 200,
  cacheReadInputTokens: 0,
  cacheCreationInputTokens: 0,
};

const FAKE_MODEL = "claude-opus-5-5";

export interface ScriptOptions {
  usage?: Partial<AiUsage>;
  /** The model that "answered", e.g. a fallback model. */
  model?: string;
  /**
   * Only a call from this feature takes the step (others skip it). Lets parallel Playwright tests, which
   * share one fake, script different features without taking each other's replies.
   */
  feature?: AiFeature;
}

type Step =
  | { kind: "reply"; text: string; options: ScriptOptions }
  | { kind: "truncated"; text: string; options: ScriptOptions }
  | { kind: "refusal"; category: string | null; options: ScriptOptions }
  | { kind: "failure"; error: Error };

/**
 * Test double for the AI client. Script what the next calls return, in order, then read back what the
 * app sent. With nothing scripted, a call fails (as if AI were unreachable).
 *
 *     ai.replyWith({ make: "Toyota" });   // next call answers with this JSON
 *     ai.replyWithText("not json");       // raw reply text, e.g. to test validation
 *     ai.refuse("cyber");                 // the model (and its fallback) declined
 *     ai.fail();                          // AI unreachable
 *     ai.lastRequest?.content             // what the app sent
 */
export class FakeAiClient implements AiClient {
  readonly requests: AiCompletionRequest[] = [];
  readonly #steps: Step[] = [];

  /** The next call answers with `output` as JSON. */
  replyWith(output: unknown, options: ScriptOptions = {}): this {
    return this.replyWithText(JSON.stringify(output), options);
  }

  /** The next call answers with this raw text. */
  replyWithText(text: string, options: ScriptOptions = {}): this {
    this.#steps.push({ kind: "reply", text, options });
    return this;
  }

  /** The next call stops at its output token limit, with this partial text. */
  truncate(text = '{"answer": "cut sh', options: ScriptOptions = {}): this {
    this.#steps.push({ kind: "truncated", text, options });
    return this;
  }

  /** The next call is declined by the model's safety classifiers (after any server-side fallback). */
  refuse(category: string | null = "cyber", options: ScriptOptions = {}): this {
    this.#steps.push({ kind: "refusal", category, options });
    return this;
  }

  /** The next `times` calls fail as if AI were unreachable. */
  fail(times = 1, error = new Error("fake AI client: service unavailable")): this {
    for (let i = 0; i < times; i++) this.#steps.push({ kind: "failure", error });
    return this;
  }

  /** Forgets scripted steps and recorded requests. */
  reset(): void {
    this.#steps.length = 0;
    this.requests.length = 0;
  }

  get lastRequest(): AiCompletionRequest | undefined {
    return this.requests.at(-1);
  }

  async complete(request: AiCompletionRequest): Promise<AiCompletion> {
    this.requests.push(request);
    const index = this.#steps.findIndex(
      (candidate) => candidate.kind === "failure" || !candidate.options.feature || candidate.options.feature === request.feature,
    );
    const step = index === -1 ? undefined : this.#steps.splice(index, 1)[0];
    if (!step) throw new Error("fake AI client: no response scripted");
    if (step.kind === "failure") throw step.error;
    const model = step.options.model ?? FAKE_MODEL;
    const usage = { ...FAKE_USAGE, ...step.options.usage };
    if (step.kind === "refusal") return { stop: "refusal", category: step.category, model, usage };
    if (request.onText) for (const chunk of chunks(step.text)) request.onText(chunk);
    return { stop: step.kind === "reply" ? "completed" : "max_tokens", text: step.text, model, usage };
  }
}

/** Splits text into a few pieces, as a stream would deliver it. */
function chunks(text: string, size = 16): string[] {
  const pieces: string[] = [];
  for (let i = 0; i < text.length; i += size) pieces.push(text.slice(i, i + size));
  return pieces;
}
