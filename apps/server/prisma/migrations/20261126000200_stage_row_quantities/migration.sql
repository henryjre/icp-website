-- Expand: per-batch passed/failed (inspection) and passed/damaged (receiving) counts replace quantity + result.
ALTER TABLE "InspectionRow" ADD COLUMN "passedQty" INTEGER NOT NULL DEFAULT 0, ADD COLUMN "failedQty" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ReceivingRow" ADD COLUMN "passedQty" INTEGER NOT NULL DEFAULT 0, ADD COLUMN "damagedQty" INTEGER NOT NULL DEFAULT 0;

-- Backfill from the legacy columns.
UPDATE "InspectionRow" SET
  "passedQty" = CASE WHEN "result" = 'PASSED' THEN "quantity" ELSE 0 END,
  "failedQty" = CASE WHEN "result" = 'FAILED' THEN "quantity" ELSE 0 END;
UPDATE "ReceivingRow" SET
  "passedQty" = CASE WHEN "result" = 'PASSED' THEN "quantity" ELSE 0 END,
  "damagedQty" = CASE WHEN "result" = 'WITH_DAMAGE' THEN "quantity" ELSE 0 END;

-- Legacy columns stay (contract later) but are no longer written.
ALTER TABLE "InspectionRow" ALTER COLUMN "quantity" DROP NOT NULL, ALTER COLUMN "result" DROP NOT NULL;
ALTER TABLE "ReceivingRow" ALTER COLUMN "quantity" DROP NOT NULL, ALTER COLUMN "result" DROP NOT NULL;

ALTER TABLE "InspectionRow" DROP CONSTRAINT "InspectionRow_failed_needs_damage";
ALTER TABLE "InspectionRow" ADD CONSTRAINT "InspectionRow_failed_needs_damage"
  CHECK ("failedQty" = 0 OR "observedDamage" IS NOT NULL);
