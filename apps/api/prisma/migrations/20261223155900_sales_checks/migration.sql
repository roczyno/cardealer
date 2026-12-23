-- Hand-written checks (not expressible in schema.prisma).
ALTER TABLE "sales" ADD CONSTRAINT "sales_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "sales" ADD CONSTRAINT "sales_parties_differ" CHECK ("seller_id" <> "winner_id");
ALTER TABLE "sales" ADD CONSTRAINT "sales_reminders_sent_range" CHECK ("reminders_sent" BETWEEN 0 AND 2);
ALTER TABLE "sales" ADD CONSTRAINT "sales_fell_through_has_reason" CHECK (
  ("status" = 'FELL_THROUGH') = ("fell_through_by" IS NOT NULL AND "fell_through_reason" IS NOT NULL)
);
ALTER TABLE "sales" ADD CONSTRAINT "sales_completed_confirmed_by_both" CHECK (
  "status" <> 'COMPLETED' OR ("seller_confirmed_at" IS NOT NULL AND "winner_confirmed_at" IS NOT NULL)
);
ALTER TABLE "sales" ADD CONSTRAINT "sales_resolved_at" CHECK (("status" = 'PENDING') = ("resolved_at" IS NULL));
