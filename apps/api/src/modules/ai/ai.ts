import { performance } from "node:perf_hooks";
import { AI_FEATURES, AiErrorCode, type AiFeature, type AiFeatures } from "@cardealer/contracts";
import type { z } from "zod";
import type { Config } from "../../config.ts";
import type { Dependencies } from "../../container.ts";
import type { AiCallOutcome } from "../../generated/prisma/client.ts";
import { AppError } from "../../http/errors.ts";
import type { AiCompletion, AiCompletionRequest, AiEffort } from "../../ports/ai-client.ts";
import { checkMonthlyBudget } from "./budget.ts";
import { circuitBreaker, type CircuitBreaker } from "./circuit-breaker.ts";
import { costMicroUsd, microUsdToUsd } from "./pricing.ts";
import { renderContent, renderSystem, type AiInput } from "./prompt.ts";
import { reserveAiCall } from "./quota.ts";

export { image, instructions, userWritten, type AiInput } from "./prompt.ts";

/** Defaults per feature: effort (low for parsing a search, higher for photo analysis) and output token cap. */
export const AI_FEATURE_SETTINGS: Record<AiFeature, { effort: AiEffort; maxOutputTokens: number }> = {
  LISTING_ASSISTANT: { effort: "high", maxOutputTokens: 16_000 },
  NATURAL_LANGUAGE_SEARCH: { effort: "low", maxOutputTokens: 4_000 },
  PRICE_GUIDANCE: { effort: "medium", maxOutputTokens: 8_000 },
  ASK_ABOUT_CAR: { effort: "medium", maxOutputTokens: 8_000 },
};

const FEATURE_FLAGS: Record<AiFeature, keyof Config> = {
  LISTING_ASSISTANT: "AI_FEATURE_LISTING_ASSISTANT",
  NATURAL_LANGUAGE_SEARCH: "AI_FEATURE_NATURAL_LANGUAGE_SEARCH",
  PRICE_GUIDANCE: "AI_FEATURE_PRICE_GUIDANCE",
  ASK_ABOUT_CAR: "AI_FEATURE_ASK_ABOUT_CAR",
};

/** One request from a feature to the model. */
export interface AiRequest<Output extends z.ZodType> {
  feature: AiFeature;
  /** The feature's fixed instructions: a constant, so it is cached. Per-request data goes in `input`. */
  system: string;
  /** What to look at: `instructions(...)`, `userWritten(label, text)` for anything a user wrote, `image(...)`. */
  input: AiInput[];
  /** The reply's shape, from contracts. The model is constrained to it and the reply is validated against it. */
  output: Output;
  /** Defaults to the feature's setting in AI_FEATURE_SETTINGS. */
  effort?: AiEffort;
  maxOutputTokens?: number;
  /** Receives the reply's raw text as it streams in (e.g. to relay a long answer). */
  onText?: (delta: string) => void;
}

export interface AiPlatform {
  /** Whether the feature can be used now: its flag is on, AI is configured, and AI is not failing. */
  isAvailable(feature: AiFeature): boolean;
  features(): AiFeatures;
  /**
   * Runs one request for the user and returns the validated reply. Throws an AppError a route can let
   * through: 503 AI_FEATURE_DISABLED / AI_UNAVAILABLE, 429 AI_QUOTA_EXCEEDED, 422 AI_DECLINED, 502 AI_INVALID_OUTPUT.
   */
  run<Output extends z.ZodType>(userId: string, request: AiRequest<Output>): Promise<z.output<Output>>;
}

/** One platform per app, so every feature's routes share the circuit breaker. */
const platforms = new WeakMap<Dependencies, AiPlatform>();

/**
 * The shared base every AI feature calls Claude through. Get it with `aiPlatform(deps)` in a route
 * factory. See the notes in `ai.md` for how a feature plugs in.
 */
export function aiPlatform(deps: Dependencies): AiPlatform {
  let platform = platforms.get(deps);
  if (!platform) {
    platform = createAiPlatform(deps, circuitBreaker(deps.clock));
    platforms.set(deps, platform);
  }
  return platform;
}

const unavailable = () =>
  new AppError(503, AiErrorCode.Unavailable, "The AI assistant is unavailable right now. Please try again later.");

function createAiPlatform(deps: Dependencies, breaker: CircuitBreaker): AiPlatform {
  const { config, ai, db, clock, logger } = deps;
  const flagOn = (feature: AiFeature) => config[FEATURE_FLAGS[feature]] === true;
  const isAvailable = (feature: AiFeature) => flagOn(feature) && ai !== null && breaker.isClosed();

  /** Records how a call ended (the usage log) and writes its log line. */
  async function finish(
    callId: string,
    context: { userId: string; feature: AiFeature; effort: AiEffort; startedAt: number },
    outcome: AiCallOutcome,
    completion?: AiCompletion,
  ) {
    const latencyMs = Math.round(performance.now() - context.startedAt);
    const usage = completion?.usage;
    const cost = completion ? costMicroUsd(completion.model, completion.usage) : 0;
    const record = {
      outcome,
      model: completion?.model ?? null,
      inputTokens: usage?.inputTokens ?? 0,
      outputTokens: usage?.outputTokens ?? 0,
      cacheReadInputTokens: usage?.cacheReadInputTokens ?? 0,
      cacheCreationInputTokens: usage?.cacheCreationInputTokens ?? 0,
      costMicroUsd: cost,
      latencyMs,
      refusalCategory: completion?.stop === "refusal" ? completion.category : null,
    };
    await db.aiCall.update({ where: { id: callId }, data: { ...record, finishedAt: clock.now() } });
    const { costMicroUsd: _micro, ...logged } = record;
    const level = outcome === "SUCCEEDED" ? "info" : "warn";
    logger[level](
      { userId: context.userId, feature: context.feature, effort: context.effort, ...logged, costUsd: microUsdToUsd(cost) },
      "ai call",
    );
    if (cost > 0) await checkMonthlyBudget(deps);
  }

  return {
    isAvailable,
    features: () => ({ features: AI_FEATURES.map((feature) => ({ feature, available: isAvailable(feature) })) }),

    async run(userId, request) {
      const { feature } = request;
      const completionRequest = toCompletionRequest(request);
      const { effort } = completionRequest;
      if (!flagOn(feature)) {
        throw new AppError(503, AiErrorCode.FeatureDisabled, "This AI feature is switched off.", { feature });
      }
      if (ai === null || !breaker.isClosed()) throw unavailable();

      const call = await reserveAiCall(db, { userId, feature, effort }, clock.now());
      const context = { userId, feature, effort, startedAt: performance.now() };

      let completion: AiCompletion;
      try {
        completion = await ai.complete(completionRequest);
      } catch (error) {
        breaker.recordFailure();
        await finish(call.id, context, "FAILED");
        logger.warn({ err: error, feature }, "AI request failed");
        throw unavailable();
      }
      breaker.recordSuccess();

      if (completion.stop === "refusal") {
        await finish(call.id, context, "REFUSED", completion);
        throw new AppError(422, AiErrorCode.Declined, "The AI assistant can't help with this request.", { feature });
      }
      const output = completion.stop === "completed" ? parseOutput(request.output, completion.text) : undefined;
      if (!output?.success) {
        await finish(call.id, context, "INVALID_OUTPUT", completion);
        logger.warn(
          { feature, stop: completion.stop, issues: output?.error.issues.map(({ path, code }) => ({ path, code })) },
          "AI reply did not match the output schema",
        );
        throw new AppError(502, AiErrorCode.InvalidOutput, "The AI assistant gave an unusable answer. Please try again.", {
          feature,
        });
      }
      await finish(call.id, context, "SUCCEEDED", completion);
      return output.data;
    },
  };
}

/**
 * What the AI client is sent for a feature's request: the rendered system prompt and input, the output
 * schema, and the effort and token cap (the feature's defaults unless the request overrides them).
 * Exported so the evaluation suites call the model exactly as the features do.
 */
export function toCompletionRequest<Output extends z.ZodType>(request: AiRequest<Output>): AiCompletionRequest {
  const settings = AI_FEATURE_SETTINGS[request.feature];
  return {
    feature: request.feature,
    system: renderSystem(request.system),
    content: renderContent(request.input),
    outputSchema: request.output,
    effort: request.effort ?? settings.effort,
    maxOutputTokens: request.maxOutputTokens ?? settings.maxOutputTokens,
    onText: request.onText,
  };
}

/** Validates the raw reply against the output schema. Never throws (a ZodError would become a 400). */
export function parseOutput<Output extends z.ZodType>(schema: Output, text: string) {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return undefined;
  }
  return schema.safeParse(json);
}
