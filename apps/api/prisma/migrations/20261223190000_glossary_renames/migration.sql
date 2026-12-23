-- Renames to the glossary's terms (GLOSSARY.md). Data-preserving: values, columns, indexes and
-- constraints are renamed in place.

-- An Auction whose end time passed is Closed, not "Ended".
ALTER TYPE "AuctionCloseReason" RENAME VALUE 'ENDED' TO 'END_TIME_PASSED';
ALTER TYPE "NotificationType" RENAME VALUE 'AUCTION_ENDED' TO 'AUCTION_CLOSED';

-- The Seller's counterpart in a Conversation is the Enquirer, not a "buyer".
ALTER TABLE "conversations" RENAME COLUMN "buyer_id" TO "enquirer_id";
ALTER TABLE "conversations" RENAME COLUMN "buyer_last_read_at" TO "enquirer_last_read_at";
ALTER TABLE "conversations" RENAME COLUMN "buyer_last_read_seq" TO "enquirer_last_read_seq";
ALTER INDEX "conversations_buyer_id_last_message_at_idx" RENAME TO "conversations_enquirer_id_last_message_at_idx";
ALTER INDEX "conversations_auction_id_buyer_id_key" RENAME TO "conversations_auction_id_enquirer_id_key";
ALTER TABLE "conversations" RENAME CONSTRAINT "conversations_buyer_id_fkey" TO "conversations_enquirer_id_fkey";

-- An external identity is a Sign-in Method, not a "provider".
ALTER TYPE "IdentityProvider" RENAME TO "ExternalSignInMethod";
ALTER TABLE "external_identities" RENAME COLUMN "provider" TO "method";
ALTER TABLE "external_identities" RENAME COLUMN "provider_user_id" TO "subject";
ALTER INDEX "external_identities_provider_provider_user_id_key" RENAME TO "external_identities_method_subject_key";
ALTER INDEX "external_identities_user_id_provider_key" RENAME TO "external_identities_user_id_method_key";
