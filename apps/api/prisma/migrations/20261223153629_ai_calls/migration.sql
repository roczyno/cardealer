-- CreateEnum
CREATE TYPE "AiFeature" AS ENUM ('LISTING_ASSISTANT', 'NATURAL_LANGUAGE_SEARCH', 'PRICE_GUIDANCE', 'ASK_ABOUT_CAR');

-- CreateEnum
CREATE TYPE "AiCallOutcome" AS ENUM ('PENDING', 'SUCCEEDED', 'REFUSED', 'INVALID_OUTPUT', 'FAILED');

-- CreateTable
CREATE TABLE "ai_calls" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "feature" "AiFeature" NOT NULL,
    "outcome" "AiCallOutcome" NOT NULL DEFAULT 'PENDING',
    "effort" TEXT NOT NULL,
    "model" TEXT,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "cache_read_input_tokens" INTEGER NOT NULL DEFAULT 0,
    "cache_creation_input_tokens" INTEGER NOT NULL DEFAULT 0,
    "cost_micro_usd" INTEGER NOT NULL DEFAULT 0,
    "latency_ms" INTEGER,
    "refusal_category" TEXT,
    "started_at" TIMESTAMPTZ(3) NOT NULL,
    "finished_at" TIMESTAMPTZ(3),

    CONSTRAINT "ai_calls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_budget_alarms" (
    "month" TEXT NOT NULL,
    "spent_micro_usd" INTEGER NOT NULL,
    "budget_micro_usd" INTEGER NOT NULL,
    "raised_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ai_budget_alarms_pkey" PRIMARY KEY ("month")
);

-- CreateIndex
CREATE INDEX "ai_calls_user_id_started_at_idx" ON "ai_calls"("user_id", "started_at");

-- CreateIndex
CREATE INDEX "ai_calls_started_at_idx" ON "ai_calls"("started_at");

-- AddForeignKey
ALTER TABLE "ai_calls" ADD CONSTRAINT "ai_calls_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
