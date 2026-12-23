import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { AiClient, AiCompletion, AiCompletionRequest, AiContentBlock } from "../../ports/ai-client.ts";

/** Claude Opus 5.5. Change it only after the evaluation suites (#39) show another model holds quality. */
export const CLAUDE_MODEL = "claude-opus-5-5";

/** Server-side refusal fallback: a declined request is re-run on Anthropic's recommended fallback model. */
const SERVER_SIDE_FALLBACK_BETA = "server-side-fallback-2026-07-01";

export interface AnthropicAiClientOptions {
  apiKey: string;
  /** Per attempt; the SDK retries twice. */
  timeoutMs: number;
  /** Defaults to CLAUDE_MODEL. The evaluation suites set it to measure another model (or a judge). */
  model?: string;
}

/**
 * Claude through the official SDK. Every request is streamed (long outputs can't hit HTTP timeouts),
 * caches the fixed system prompt, asks for a structured output in the request's schema, sets the
 * feature's effort, and opts into the server-side refusal fallback. Thinking is adaptive (always on
 * for this model; effort controls its depth). Never exercised in tests: they use FakeAiClient.
 */
export class AnthropicAiClient implements AiClient {
  readonly #client: Anthropic;
  readonly #model: string;

  constructor(options: AnthropicAiClientOptions) {
    this.#client = new Anthropic({ apiKey: options.apiKey, timeout: options.timeoutMs, maxRetries: 2 });
    this.#model = options.model ?? CLAUDE_MODEL;
  }

  async complete(request: AiCompletionRequest): Promise<AiCompletion> {
    // The helper adapts the zod schema to what structured outputs accept. Its `parse` is dropped so the
    // SDK returns the raw text: the platform validates it, and a refusal is never masked by a parse error.
    const { parse: _parse, ...format } = betaZodOutputFormat(request.outputSchema);
    const stream = this.#client.beta.messages.stream({
      model: this.#model,
      max_tokens: request.maxOutputTokens,
      betas: [SERVER_SIDE_FALLBACK_BETA],
      fallbacks: "default",
      system: [{ type: "text", text: request.system, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: request.content.map(toContentBlock) }],
      output_config: { effort: request.effort, format },
    });
    if (request.onText) stream.on("text", request.onText);
    const message = await stream.finalMessage();

    const usage = {
      inputTokens: message.usage.input_tokens,
      outputTokens: message.usage.output_tokens,
      cacheReadInputTokens: message.usage.cache_read_input_tokens ?? 0,
      cacheCreationInputTokens: message.usage.cache_creation_input_tokens ?? 0,
    };
    if (message.stop_reason === "refusal") {
      const category = message.stop_details?.type === "refusal" ? (message.stop_details.category ?? null) : null;
      return { stop: "refusal", category, model: message.model, usage };
    }
    const text = message.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("");
    if (message.stop_reason === "max_tokens") return { stop: "max_tokens", text, model: message.model, usage };
    return { stop: "completed", text, model: message.model, usage };
  }
}

function toContentBlock(block: AiContentBlock): Anthropic.Beta.BetaContentBlockParam {
  if (block.type === "text") return { type: "text", text: block.text };
  const { source } = block;
  return source.kind === "url"
    ? { type: "image", source: { type: "url", url: source.url } }
    : { type: "image", source: { type: "base64", media_type: source.mediaType, data: source.data } };
}
