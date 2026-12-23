-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'PLAN_EXPIRING';
ALTER TYPE "NotificationType" ADD VALUE 'PLAN_LAPSED';

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "plan" "Plan" NOT NULL,
    "amount" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "failure_reason" TEXT,
    "channel" TEXT,
    "paid_at" TIMESTAMPTZ(3),
    "period_starts_at" TIMESTAMPTZ(3),
    "period_ends_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payments_reference_key" ON "payments"("reference");

-- CreateIndex
CREATE INDEX "payments_user_id_created_at_idx" ON "payments"("user_id", "created_at");

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Only paid Plans are bought; amounts are positive pesewas; a paid period runs forwards.
ALTER TABLE "payments" ADD CONSTRAINT "payments_plan_paid" CHECK ("plan" <> 'FREE');
ALTER TABLE "payments" ADD CONSTRAINT "payments_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "payments" ADD CONSTRAINT "payments_period" CHECK ("period_ends_at" IS NULL OR "period_ends_at" > "period_starts_at");
-- A SUCCEEDED Payment records when it was paid and the period it gave.
ALTER TABLE "payments" ADD CONSTRAINT "payments_succeeded_complete"
  CHECK ("status" <> 'SUCCEEDED' OR ("paid_at" IS NOT NULL AND "period_starts_at" IS NOT NULL AND "period_ends_at" IS NOT NULL));
