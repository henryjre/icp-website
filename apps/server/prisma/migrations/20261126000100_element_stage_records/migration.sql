-- CreateEnum
CREATE TYPE "StageType" AS ENUM ('PRE_DELIVERY_INSPECTION', 'DELIVERY_RECEIVING', 'INSTALLATION');

-- CreateEnum
CREATE TYPE "InspectionResult" AS ENUM ('PASSED', 'FAILED');

-- CreateEnum
CREATE TYPE "ReceivingResult" AS ENUM ('PASSED', 'WITH_DAMAGE');

-- CreateEnum
CREATE TYPE "CardinalDirection" AS ENUM ('N', 'E', 'S', 'W');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.



-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.



-- CreateTable
CREATE TABLE "StageRecord" (
    "id" TEXT NOT NULL,
    "elementId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "stage" "StageType" NOT NULL,
    "date" DATE NOT NULL,
    "personName" TEXT,
    "documentId" TEXT,
    "createdById" TEXT NOT NULL,
    "updatedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StageRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InspectionRow" (
    "id" TEXT NOT NULL,
    "stageRecordId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "batch" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "result" "InspectionResult" NOT NULL,
    "observedDamage" TEXT,
    "repairDate" DATE,

    CONSTRAINT "InspectionRow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReceivingRow" (
    "id" TEXT NOT NULL,
    "stageRecordId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "batch" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "result" "ReceivingResult" NOT NULL,
    "remarks" TEXT,

    CONSTRAINT "ReceivingRow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InstallationRow" (
    "id" TEXT NOT NULL,
    "stageRecordId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "batch" TEXT NOT NULL,
    "catchBasinNumber" TEXT NOT NULL,
    "direction" "CardinalDirection" NOT NULL,
    "isEndPart" BOOLEAN NOT NULL DEFAULT false,
    "remarks" TEXT,

    CONSTRAINT "InstallationRow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StagePhoto" (
    "id" TEXT NOT NULL,
    "s3Key" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stageRecordId" TEXT,
    "inspectionRowId" TEXT,

    CONSTRAINT "StagePhoto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StageRecord_documentId_key" ON "StageRecord"("documentId");

-- CreateIndex
CREATE INDEX "StageRecord_projectId_idx" ON "StageRecord"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "StageRecord_elementId_stage_key" ON "StageRecord"("elementId", "stage");

-- CreateIndex
CREATE INDEX "InspectionRow_stageRecordId_idx" ON "InspectionRow"("stageRecordId");

-- CreateIndex
CREATE INDEX "ReceivingRow_stageRecordId_idx" ON "ReceivingRow"("stageRecordId");

-- CreateIndex
CREATE INDEX "InstallationRow_stageRecordId_idx" ON "InstallationRow"("stageRecordId");

-- CreateIndex
CREATE UNIQUE INDEX "StagePhoto_s3Key_key" ON "StagePhoto"("s3Key");

-- CreateIndex
CREATE INDEX "StagePhoto_stageRecordId_idx" ON "StagePhoto"("stageRecordId");

-- CreateIndex
CREATE INDEX "StagePhoto_inspectionRowId_idx" ON "StagePhoto"("inspectionRowId");

-- AddForeignKey
ALTER TABLE "StageRecord" ADD CONSTRAINT "StageRecord_elementId_fkey" FOREIGN KEY ("elementId") REFERENCES "Element"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StageRecord" ADD CONSTRAINT "StageRecord_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StageRecord" ADD CONSTRAINT "StageRecord_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StageRecord" ADD CONSTRAINT "StageRecord_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StageRecord" ADD CONSTRAINT "StageRecord_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InspectionRow" ADD CONSTRAINT "InspectionRow_stageRecordId_fkey" FOREIGN KEY ("stageRecordId") REFERENCES "StageRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceivingRow" ADD CONSTRAINT "ReceivingRow_stageRecordId_fkey" FOREIGN KEY ("stageRecordId") REFERENCES "StageRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstallationRow" ADD CONSTRAINT "InstallationRow_stageRecordId_fkey" FOREIGN KEY ("stageRecordId") REFERENCES "StageRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StagePhoto" ADD CONSTRAINT "StagePhoto_stageRecordId_fkey" FOREIGN KEY ("stageRecordId") REFERENCES "StageRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StagePhoto" ADD CONSTRAINT "StagePhoto_inspectionRowId_fkey" FOREIGN KEY ("inspectionRowId") REFERENCES "InspectionRow"("id") ON DELETE CASCADE ON UPDATE CASCADE;


UPDATE "Element" SET "status" = 'Received' WHERE "status" = 'Delivered';
ALTER TABLE "InspectionRow" ADD CONSTRAINT "InspectionRow_failed_needs_damage"
  CHECK ("result" <> 'FAILED' OR "observedDamage" IS NOT NULL);
ALTER TABLE "StagePhoto" ADD CONSTRAINT "StagePhoto_one_parent"
  CHECK (num_nonnulls("stageRecordId", "inspectionRowId") = 1);
