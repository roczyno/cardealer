import type { AiUsage } from "../../ports/ai-client.ts";

/** US dollars per million tokens. Cache writes are the 5-minute TTL rate (1.25x input). */
interface ModelPrice {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

/** The main model and the models the server-side refusal fallback may answer with. */
const PRICES: Record<string, ModelPrice> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-opus-5": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  "claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  // A cheaper candidate the evaluation suites (#39) can measure against the main model.
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
};

/** For a model not listed above: the dearest listed price, so the budget errs on the safe side. */
const UNKNOWN_MODEL_PRICE: ModelPrice = { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 };

/** What a call cost, in millionths of a US dollar, rounded up. (USD per million tokens = micro-USD per token.) */
export function costMicroUsd(model: string, usage: AiUsage): number {
  const price = PRICES[model] ?? UNKNOWN_MODEL_PRICE;
  return Math.ceil(
    usage.inputTokens * price.input +
      usage.outputTokens * price.output +
      usage.cacheReadInputTokens * price.cacheRead +
      usage.cacheCreationInputTokens * price.cacheWrite,
  );
}

export const microUsdToUsd = (micro: number) => micro / 1_000_000;
