-- Hand-written checks (not expressible in schema.prisma).
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_parties_differ" CHECK ("seller_id" <> "buyer_id");
ALTER TABLE "messages" ADD CONSTRAINT "messages_sender_matches_kind" CHECK (("kind" = 'USER') = ("sender_id" IS NOT NULL));
ALTER TABLE "messages" ADD CONSTRAINT "messages_sale_only_on_system" CHECK ("sale_id" IS NULL OR "kind" = 'SYSTEM');
ALTER TABLE "messages" ADD CONSTRAINT "messages_body_not_blank" CHECK (length(btrim("body")) > 0);
