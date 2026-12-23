-- AlterEnum
ALTER TYPE "SessionRevocationReason" ADD VALUE 'ACCOUNT_DELETED';

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "deleted_at" TIMESTAMPTZ(3);
