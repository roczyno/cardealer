-- Hand-written checks (not expressible in schema.prisma). Separate from the migration that adds the
-- REMOVED enum value: Postgres can't use a new enum value in the transaction that adds it.
ALTER TABLE "auctions" ADD CONSTRAINT "auctions_removed_at_iff_removed" CHECK (("status" = 'REMOVED') = ("removed_at" IS NOT NULL));
ALTER TABLE "auctions" ADD CONSTRAINT "auctions_removed_reason" CHECK ("removed_at" IS NULL OR "removal_reason" IS NOT NULL);
ALTER TABLE "auctions" ADD CONSTRAINT "auctions_removed_no_winner" CHECK ("status" <> 'REMOVED' OR "winner_id" IS NULL);
ALTER TABLE "users" ADD CONSTRAINT "users_suspension_reason_iff_suspended" CHECK (("suspended_at" IS NULL) = ("suspension_reason" IS NULL));
ALTER TABLE "reports" ADD CONSTRAINT "reports_details_length" CHECK (char_length("details") BETWEEN 1 AND 1000);
ALTER TABLE "reports" ADD CONSTRAINT "reports_resolved_iff_not_open" CHECK (("status" = 'OPEN') = ("resolved_at" IS NULL));
ALTER TABLE "reports" ADD CONSTRAINT "reports_resolved_by_iff_resolved" CHECK (("resolved_at" IS NULL) = ("resolved_by_id" IS NULL));
