-- Hand-written checks (not expressible in schema.prisma).
ALTER TABLE "ratings" ADD CONSTRAINT "ratings_score_range" CHECK ("score" BETWEEN 1 AND 5);
ALTER TABLE "ratings" ADD CONSTRAINT "ratings_parties_differ" CHECK ("rater_id" <> "ratee_id");
ALTER TABLE "ratings" ADD CONSTRAINT "ratings_comment_length" CHECK (char_length("comment") BETWEEN 1 AND 1000);
