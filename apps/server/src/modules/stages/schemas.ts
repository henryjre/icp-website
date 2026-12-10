import { z } from "zod";
import { HttpError } from "../../utils/httpError.js";

export const MAX_UPLOAD_SIZE_BYTES = 25 * 1024 * 1024;

export const stageParamSchema = z.object({
  projectId: z.string().min(1),
  elementId: z.string().min(1),
  stage: z.enum(["PRE_DELIVERY_INSPECTION", "DELIVERY_RECEIVING", "INSTALLATION"]),
});

export const stageUploadUrlBodySchema = z.object({
  fileName: z.string().min(1),
  mimeType: z.string().min(1),
  sizeBytes: z.number().int().positive().max(MAX_UPLOAD_SIZE_BYTES, "File must be 25 MB or smaller."),
  kind: z.enum(["photo", "pdf"]),
});

const file = z.object({
  s3Key: z.string().min(1),
  name: z.string().min(1),
  mimeType: z.string().min(1),
  sizeBytes: z.number().int().positive().max(MAX_UPLOAD_SIZE_BYTES),
});
const photo = file.refine((f) => f.mimeType.startsWith("image/"), "Photos must be images.");
const photos = z.array(photo).max(10).default([]);
const pdf = file.refine((f) => f.mimeType === "application/pdf", "Document must be a PDF.").nullable().default(null);

const date = z.string().date();
const personName = z.string().trim().min(1).max(120);
const batch = z.string().trim().min(1).max(30);
const qty = z.number().int().min(0).max(100000);
const text = z.string().trim().max(1000);
const needsPieces = (total: number, ctx: z.RefinementCtx) => {
  if (total === 0) ctx.addIssue({ code: "custom", path: ["passedQty"], message: "Enter at least one piece." });
};
const rows = <T extends z.ZodTypeAny>(row: T) => z.array(row).min(1).max(50);

export const inspectionBodySchema = z.object({
  date,
  personName,
  rows: rows(
    z
      .object({
        batch,
        passedQty: qty,
        failedQty: qty,
        observedDamage: text.optional(),
        repairDate: date.optional(),
        repairPhotos: photos,
      })
      .superRefine((row, ctx) => {
        needsPieces(row.passedQty + row.failedQty, ctx);
        if (row.failedQty > 0 && !row.observedDamage) {
          ctx.addIssue({ code: "custom", path: ["observedDamage"], message: "Describe the observed damage." });
        }
      })
      .transform((row) =>
        row.failedQty === 0
          ? { ...row, observedDamage: undefined, repairDate: undefined, repairPhotos: [] }
          : row,
      ),
  ),
  photos,
  pdf,
});

export const receivingBodySchema = z.object({
  date,
  personName,
  rows: rows(
    z
      .object({ batch, passedQty: qty, damagedQty: qty, remarks: text.optional() })
      .superRefine((row, ctx) => needsPieces(row.passedQty + row.damagedQty, ctx)),
  ),
  photos,
  pdf,
});

export const installationBodySchema = z.object({
  date,
  rows: rows(
    z.object({
      batch,
      catchBasinNumber: z.string().trim().min(1).max(30),
      direction: z.string().trim().min(1).max(60),
      isEndPart: z.boolean(),
      remarks: text.optional(),
    }),
  ),
});

export const stageBodySchemas = {
  PRE_DELIVERY_INSPECTION: inspectionBodySchema,
  DELIVERY_RECEIVING: receivingBodySchema,
  INSTALLATION: installationBodySchema,
} as const;

export type InspectionBody = z.infer<typeof inspectionBodySchema>;
export type ReceivingBody = z.infer<typeof receivingBodySchema>;
export type InstallationBody = z.infer<typeof installationBodySchema>;

export function assertKeysUnderPrefix(keys: string[], prefix: string): void {
  if (keys.some((key) => !key.startsWith(prefix))) {
    throw new HttpError(400, "Upload does not belong to this element.");
  }
}
