-- CreateEnum
CREATE TYPE "public"."PaymentSubmissionStatus" AS ENUM ('Pending', 'Approved', 'Rejected');

-- CreateTable
CREATE TABLE "public"."PaymentSubmission" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "referenceNumber" TEXT NOT NULL,
    "receiptS3Key" TEXT NOT NULL,
    "receiptMimeType" TEXT NOT NULL,
    "status" "public"."PaymentSubmissionStatus" NOT NULL DEFAULT 'Pending',
    "reviewNote" TEXT,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "PaymentSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PaymentSubmission_receiptS3Key_key" ON "public"."PaymentSubmission"("receiptS3Key");

-- CreateIndex
CREATE INDEX "PaymentSubmission_invoiceId_idx" ON "public"."PaymentSubmission"("invoiceId");

-- CreateIndex
CREATE INDEX "PaymentSubmission_status_idx" ON "public"."PaymentSubmission"("status");

-- AddForeignKey
ALTER TABLE "public"."PaymentSubmission" ADD CONSTRAINT "PaymentSubmission_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "public"."Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;
