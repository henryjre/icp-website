-- AlterTable
ALTER TABLE "public"."Invoice" ADD COLUMN     "items" JSONB;

-- AlterTable
ALTER TABLE "public"."SubscriptionConfig" ADD COLUMN     "items" JSONB;
