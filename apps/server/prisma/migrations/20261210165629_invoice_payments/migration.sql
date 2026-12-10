-- AlterTable
ALTER TABLE "public"."PaymentSubmission" ADD COLUMN     "amountCents" INTEGER;

-- CreateTable
CREATE TABLE "public"."Payment" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "referenceNumber" TEXT,
    "submissionId" TEXT,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Payment_number_key" ON "public"."Payment"("number");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_submissionId_key" ON "public"."Payment"("submissionId");

-- CreateIndex
CREATE INDEX "Payment_invoiceId_idx" ON "public"."Payment"("invoiceId");

-- AddForeignKey
ALTER TABLE "public"."Payment" ADD CONSTRAINT "Payment_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "public"."Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Payment" ADD CONSTRAINT "Payment_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "public"."PaymentSubmission"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill: every invoice already marked Paid was paid in full, so it gets one payment for its whole amount, linked to
-- its latest approved submission when there is one (otherwise it was marked paid by hand). Without this, paid invoices
-- would show a balance once balances are worked out from payments.
INSERT INTO "public"."Payment" ("id", "invoiceId", "amountCents", "receivedAt", "referenceNumber", "submissionId")
SELECT
  'pay_' || md5(i."id" || clock_timestamp()::text),
  i."id",
  i."amountCents",
  COALESCE(i."paidAt", i."createdAt"),
  s."referenceNumber",
  s."id"
FROM "public"."Invoice" i
LEFT JOIN LATERAL (
  SELECT ps."id", ps."referenceNumber"
  FROM "public"."PaymentSubmission" ps
  WHERE ps."invoiceId" = i."id" AND ps."status" = 'Approved'
  ORDER BY ps."reviewedAt" DESC NULLS LAST, ps."submittedAt" DESC
  LIMIT 1
) s ON TRUE
WHERE i."status" = 'Paid'
ORDER BY COALESCE(i."paidAt", i."createdAt");
