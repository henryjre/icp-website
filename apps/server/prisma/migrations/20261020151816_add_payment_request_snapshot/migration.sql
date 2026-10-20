-- CreateEnum
CREATE TYPE "public"."PaymentRequestStatus" AS ENUM ('Pending', 'Completed', 'Failed');

-- CreateTable
CREATE TABLE "public"."PaymentRequestSnapshot" (
    "id" TEXT NOT NULL,
    "hitpayReferenceNumber" TEXT NOT NULL,
    "invoiceIds" TEXT[],
    "totalAmountCents" INTEGER NOT NULL,
    "feeCents" INTEGER NOT NULL,
    "method" TEXT NOT NULL,
    "status" "public"."PaymentRequestStatus" NOT NULL DEFAULT 'Pending',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "PaymentRequestSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PaymentRequestSnapshot_hitpayReferenceNumber_key" ON "public"."PaymentRequestSnapshot"("hitpayReferenceNumber");

-- CreateIndex
CREATE INDEX "PaymentRequestSnapshot_status_idx" ON "public"."PaymentRequestSnapshot"("status");
