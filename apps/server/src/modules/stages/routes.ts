import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import type { Prisma } from "@prisma/client";
import type { StageType } from "@icp/shared";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { optionalAuthGuard } from "../../middleware/optionalAuthGuard.js";
import { authGuard } from "../../middleware/authGuard.js";
import { assertCanEditProjectStages, canEditProjectStages } from "../_shared/permissions.js";
import { HttpError } from "../../utils/httpError.js";
import { createPresignedUploadUrl, objectSize, removeObject } from "../../lib/s3.js";
import { env } from "../../config/env.js";
import { buildSummarySheet } from "./summary.js";
import { toXlsxBuffer } from "./xlsx.js";
import { mapStageRecord } from "../_shared/mappers.js";
import { elementIdParamSchema } from "../documents/schemas.js";
import {
  assertKeysUnderPrefix,
  MAX_UPLOAD_SIZE_BYTES,
  stageBodySchemas,
  stageParamSchema,
  stageUploadUrlBodySchema,
  type InspectionBody,
  type InstallationBody,
  type ReceivingBody,
} from "./schemas.js";
import {
  canDeleteStage,
  canSaveStage,
  keysToRemove,
  stageKeyPrefix,
  statusAfterDelete,
  statusAfterSave,
  STAGE_ORDER,
} from "./rules.js";

const stageOnlyParams = stageParamSchema.omit({ projectId: true });
const STAGE_LABEL: Record<StageType, string> = {
  PRE_DELIVERY_INSPECTION: "Pre-Delivery Inspection",
  DELIVERY_RECEIVING: "Delivery Receiving",
  INSTALLATION: "Installation",
};
const include = {
  updatedBy: true,
  document: { include: { uploadedBy: true } },
  inspection: { include: { photos: true } },
  receiving: true,
  install: true,
  photos: true,
} satisfies Prisma.StageRecordInclude;

const EXPIRED_UPLOAD = "Some attached files are no longer available. Remove them and attach them again.";
// Exports build a workbook and QR code on every call and need no sign-in, so cap them per visitor.
const exportLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { message: "Too many downloads. Try again in a minute." },
});

const sanitizeName = (value: string) => value.replace(/[^a-zA-Z0-9._-]/g, "_");
const toDate = (value: string) => new Date(`${value}T00:00:00.000Z`);

async function removeKeys(keys: string[]) {
  await Promise.all(
    keys.map((key) =>
      removeObject(key).catch((error) => console.error(`Failed to remove S3 object ${key}`, error)),
    ),
  );
}

async function loadElement(elementId: string) {
  const element = await prisma.element.findUnique({ where: { id: elementId } });
  if (!element) throw new HttpError(404, "Element not found");
  return element;
}

// Every s3Key a stage record currently owns (photos, repair photos, PDF).
async function recordKeys(tx: Prisma.TransactionClient, recordId: string) {
  const record = await tx.stageRecord.findUnique({
    where: { id: recordId },
    include: { photos: true, inspection: { include: { photos: true } }, document: true },
  });
  if (!record) return [];
  return [
    ...record.photos.map((p) => p.s3Key),
    ...record.inspection.flatMap((r) => r.photos.map((p) => p.s3Key)),
    ...(record.document ? [record.document.s3Key] : []),
  ];
}

export const elementsStagesRouter = Router();

elementsStagesRouter.get(
  "/:elementId/stages",
  optionalAuthGuard,
  asyncHandler(async (req, res) => {
    const { elementId } = elementIdParamSchema.parse(req.params);
    const element = await loadElement(elementId);
    const records = await prisma.stageRecord.findMany({ where: { elementId }, include });
    const existing = records.map((r) => r.stage);

    const mapped: Partial<Record<StageType, Awaited<ReturnType<typeof mapStageRecord>>>> = {};
    for (const record of records) mapped[record.stage] = await mapStageRecord(record);

    const allowed = Object.fromEntries(
      STAGE_ORDER.map((stage) => [
        stage,
        { canSave: canSaveStage(stage, element.status, existing), canDelete: canDeleteStage(stage, existing) },
      ]),
    ) as Record<StageType, { canSave: boolean; canDelete: boolean }>;

    return res.json({ records: mapped, allowed, canEdit: await canEditProjectStages(req.user, element.projectId) });
  }),
);

const summaryInclude = { inspection: { include: { photos: true } }, receiving: true, install: true, photos: true } satisfies Prisma.StageRecordInclude;

async function loadSummary(elementId: string) {
  const element = await prisma.element.findUnique({ where: { id: elementId }, include: { project: true } });
  if (!element) throw new HttpError(404, "Element not found");
  const records = await prisma.stageRecord.findMany({ where: { elementId }, include: summaryInclude });
  return { element, sheet: buildSummarySheet(element, records, new Date()) };
}

elementsStagesRouter.get(
  "/:elementId/stages/summary",
  optionalAuthGuard,
  asyncHandler(async (req, res) => {
    const { elementId } = elementIdParamSchema.parse(req.params);
    return res.json((await loadSummary(elementId)).sheet);
  }),
);

elementsStagesRouter.get(
  "/:elementId/stages/summary.xlsx",
  exportLimiter,
  optionalAuthGuard,
  asyncHandler(async (req, res) => {
    const { elementId } = elementIdParamSchema.parse(req.params);
    const { element, sheet } = await loadSummary(elementId);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${sanitizeName(element.serialNumber || element.name)}-summary.xlsx"`);
    // Same link the element page's QR code uses: /e/<shortToken> on the public site.
    const site = (env.PUBLIC_SITE_URL ?? env.VITE_PUBLIC_SITE_URL ?? "").replace(/\/+$/, "");
    return res.send(await toXlsxBuffer(sheet, site && element.shortToken ? `${site}/e/${element.shortToken}` : undefined));
  }),
);

elementsStagesRouter.post(
  "/:elementId/stages/upload-url",
  authGuard,
  asyncHandler(async (req, res) => {
    const { elementId } = elementIdParamSchema.parse(req.params);
    const element = await loadElement(elementId);
    await assertCanEditProjectStages(req.user, element.projectId);
    const { fileName, mimeType, kind } = stageUploadUrlBodySchema.parse(req.body);
    if (kind === "pdf" ? mimeType !== "application/pdf" : !mimeType.startsWith("image/")) {
      throw new HttpError(400, kind === "pdf" ? "Document must be a PDF." : "Photos must be images.");
    }
    const key = `${stageKeyPrefix(element.projectId, element.shortToken)}${Date.now()}-${sanitizeName(fileName)}`;
    const uploadUrl = await createPresignedUploadUrl({ key, mimeType });
    await prisma.pendingUpload.create({ data: { s3Key: key } });
    return res.json({ uploadUrl, s3Key: key, expiresInSeconds: env.S3_PRESIGNED_EXPIRES_SECONDS });
  }),
);

elementsStagesRouter.put(
  "/:elementId/stages/:stage",
  authGuard,
  asyncHandler(async (req, res) => {
    const { elementId, stage } = stageOnlyParams.parse(req.params);
    const element = await loadElement(elementId);
    await assertCanEditProjectStages(req.user, element.projectId);
    const body = stageBodySchemas[stage].parse(req.body);
    const prefix = stageKeyPrefix(element.projectId, element.shortToken);
    const userId = req.user!.id;

    // Installation has no files; the schema strips them
    const { photos, pdf } = "photos" in body ? body : { photos: [], pdf: null };
    const repairPhotos =
      stage === "PRE_DELIVERY_INSPECTION" ? (body as InspectionBody).rows.flatMap((r) => r.repairPhotos) : [];
    const newKeys = [...photos, ...repairPhotos, ...(pdf ? [pdf] : [])].map((f) => f.s3Key);
    assertKeysUnderPrefix(newKeys, prefix);
    if (new Set(newKeys).size !== newKeys.length) throw new HttpError(400, "Duplicate file in upload.");

    // Files this save adds (not kept from before) must be real, unclaimed uploads within the size limit.
    // The client reports sizes, but a presigned PUT accepts any size, so check what S3 actually stored.
    const [ownedPhotos, ownedDocs] = await Promise.all([
      prisma.stagePhoto.findMany({ where: { s3Key: { in: newKeys } }, select: { s3Key: true } }),
      prisma.document.findMany({ where: { s3Key: { in: newKeys } }, select: { s3Key: true } }),
    ]);
    const owned = new Set([...ownedPhotos, ...ownedDocs].map((f) => f.s3Key));
    const fresh = newKeys.filter((k) => !owned.has(k));
    const sizes = await Promise.all(fresh.map(objectSize));
    if (sizes.some((size) => size === null)) throw new HttpError(400, EXPIRED_UPLOAD);
    const tooBig = fresh.filter((_, i) => sizes[i]! > MAX_UPLOAD_SIZE_BYTES);
    if (tooBig.length) {
      await removeKeys(tooBig);
      await prisma.pendingUpload.deleteMany({ where: { s3Key: { in: tooBig } } });
      throw new HttpError(400, "Files must be 25 MB or smaller.");
    }

    const { record, status, oldKeys } = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "Element" WHERE "id" = ${elementId} FOR UPDATE`;
      const current = await tx.element.findUniqueOrThrow({ where: { id: elementId } });
      const existing = (await tx.stageRecord.findMany({ where: { elementId }, select: { stage: true } })).map(
        (r) => r.stage,
      );
      if (!canSaveStage(stage, current.status, existing)) {
        throw new HttpError(409, "Record the previous stage first.");
      }
      // Claim the new files. A count short means the sweep removed one (or it was never issued), so don't save a record pointing at nothing.
      const claimed = await tx.pendingUpload.deleteMany({ where: { s3Key: { in: fresh } } });
      if (claimed.count !== fresh.length) throw new HttpError(400, EXPIRED_UPLOAD);

      const prior = await tx.stageRecord.findUnique({ where: { elementId_stage: { elementId, stage } } });
      const oldKeys = prior ? await recordKeys(tx, prior.id) : [];
      if (prior) {
        await tx.stagePhoto.deleteMany({ where: { OR: [{ stageRecordId: prior.id }, { inspectionRow: { stageRecordId: prior.id } }] } });
        await tx.inspectionRow.deleteMany({ where: { stageRecordId: prior.id } });
        await tx.receivingRow.deleteMany({ where: { stageRecordId: prior.id } });
        await tx.installationRow.deleteMany({ where: { stageRecordId: prior.id } });
        await tx.stageRecord.update({ where: { id: prior.id }, data: { documentId: null } });
        if (prior.documentId) await tx.document.delete({ where: { id: prior.documentId } });
      }

      const document = pdf
        ? await tx.document.create({
            data: {
              projectId: element.projectId,
              elementId,
              scope: "ELEMENT",
              category: stage === "PRE_DELIVERY_INSPECTION" ? "INSPECTION_SHEET" : "DELIVERY_RECEIPT",
              name: pdf.name,
              docType: "PDF",
              sizeBytes: pdf.sizeBytes,
              mimeType: pdf.mimeType,
              s3Key: pdf.s3Key,
              uploadedById: userId,
            },
          })
        : null;

      const data = {
        date: toDate(body.date),
        personName: "personName" in body ? body.personName : null,
        documentId: document?.id ?? null,
        updatedById: userId,
      };
      const saved = await tx.stageRecord.upsert({
        where: { elementId_stage: { elementId, stage } },
        create: { ...data, elementId, projectId: element.projectId, stage, createdById: userId },
        update: data,
      });

      const photo = (f: (typeof photos)[number]) => ({
        s3Key: f.s3Key,
        name: f.name,
        mimeType: f.mimeType,
        sizeBytes: f.sizeBytes,
      });
      if (photos.length) {
        await tx.stagePhoto.createMany({ data: photos.map((f) => ({ ...photo(f), stageRecordId: saved.id })) });
      }

      if (stage === "PRE_DELIVERY_INSPECTION") {
        for (const [i, row] of (body as InspectionBody).rows.entries()) {
          await tx.inspectionRow.create({
            data: {
              stageRecordId: saved.id,
              sortOrder: i,
              batch: row.batch,
              passedQty: row.passedQty,
              failedQty: row.failedQty,
              observedDamage: row.observedDamage ?? null,
              repairDate: row.repairDate ? toDate(row.repairDate) : null,
              photos: { create: row.repairPhotos.map(photo) },
            },
          });
        }
      } else if (stage === "DELIVERY_RECEIVING") {
        await tx.receivingRow.createMany({
          data: (body as ReceivingBody).rows.map((row, i) => ({
            stageRecordId: saved.id,
            sortOrder: i,
            batch: row.batch,
            passedQty: row.passedQty,
            damagedQty: row.damagedQty,
            remarks: row.remarks ?? null,
          })),
        });
      } else {
        await tx.installationRow.createMany({
          data: (body as InstallationBody).rows.map((row, i) => ({
            stageRecordId: saved.id,
            sortOrder: i,
            batch: row.batch,
            catchBasinNumber: row.catchBasinNumber,
            direction: row.direction,
            isEndPart: row.isEndPart,
            remarks: row.remarks ?? null,
          })),
        });
      }

      const status = statusAfterSave(stage, current.status);
      await tx.element.update({ where: { id: elementId }, data: { status } });
      await tx.activity.create({
        data: {
          projectId: element.projectId,
          elementId,
          action: `${STAGE_LABEL[stage]} saved`,
          description: `${STAGE_LABEL[stage]} recorded for ${element.name}`,
          type: "status",
          actorId: userId,
        },
      });

      return { record: await tx.stageRecord.findUniqueOrThrow({ where: { id: saved.id }, include }), status, oldKeys };
    }).catch((error) => {
      if ((error as { code?: string }).code === "P2002") {
        throw new HttpError(409, "This stage was just saved by someone else. Reload and try again.");
      }
      throw error;
    });

    await removeKeys(keysToRemove(oldKeys, newKeys));
    return res.json({ record: await mapStageRecord(record), status });
  }),
);

elementsStagesRouter.delete(
  "/:elementId/stages/:stage",
  authGuard,
  asyncHandler(async (req, res) => {
    const { elementId, stage } = stageOnlyParams.parse(req.params);
    const element = await loadElement(elementId);
    await assertCanEditProjectStages(req.user, element.projectId);

    const { status, keys } = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "Element" WHERE "id" = ${elementId} FOR UPDATE`;
      const current = await tx.element.findUniqueOrThrow({ where: { id: elementId } });
      const records = await tx.stageRecord.findMany({ where: { elementId }, select: { id: true, stage: true } });
      if (!canDeleteStage(stage, records.map((r) => r.stage))) {
        throw new HttpError(409, "Only the latest stage can be deleted.");
      }
      const record = records.find((r) => r.stage === stage)!;
      const keys = await recordKeys(tx, record.id);
      const withDoc = await tx.stageRecord.findUniqueOrThrow({ where: { id: record.id } });
      await tx.stageRecord.delete({ where: { id: record.id } });
      if (withDoc.documentId) await tx.document.delete({ where: { id: withDoc.documentId } });

      const status = statusAfterDelete(stage, current.status);
      await tx.element.update({ where: { id: elementId }, data: { status } });
      await tx.activity.create({
        data: {
          projectId: element.projectId,
          elementId,
          action: `${STAGE_LABEL[stage]} deleted`,
          description: `${STAGE_LABEL[stage]} record removed for ${element.name}`,
          type: "status",
          actorId: req.user!.id,
        },
      });
      return { status, keys };
    });

    await removeKeys(keys);
    return res.json({ status });
  }),
);
