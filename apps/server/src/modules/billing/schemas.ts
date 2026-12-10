import { z } from "zod";

export const superadminLoginBodySchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const markPaidParamsSchema = z.object({
  id: z.string().min(1),
});

const paymentMethodTypeSchema = z.enum(["Bank", "QRPh", "Ewallet", "Check"]);

export const createPaymentMethodBodySchema = z.object({
  type: paymentMethodTypeSchema,
  label: z.string().min(1),
  details: z.string().min(1),
  // null clears an image on update.
  imageUrl: z.string().url().nullable().optional(),
  logoUrl: z.string().url().nullable().optional(),
  brandColor: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i, "Colour must be a hex value like #1a237e.")
    .nullable()
    .optional(),
  sortOrder: z.number().int().optional(),
});

export const updatePaymentMethodBodySchema = createPaymentMethodBodySchema.partial();

export const paymentMethodIdParamSchema = z.object({
  id: z.string().min(1),
});

export const subscriptionLineItemSchema = z.object({
  label: z.string().trim().min(1).max(120),
  amountCents: z.number().int().positive(),
});

export const updateSubscriptionBodySchema = z.object({
  items: z.array(subscriptionLineItemSchema).min(1).max(20),
});

export const uploadUrlBodySchema = z.object({
  fileName: z.string().min(1),
  mimeType: z.string().min(1),
});

export const setSiteAccessBodySchema = z.object({
  on: z.boolean(),
});

export const MAX_RECEIPT_SIZE_BYTES = 10 * 1024 * 1024;

const receiptMimeTypeSchema = z
  .string()
  .refine((value) => value.startsWith("image/") || value === "application/pdf", "Receipt must be an image or a PDF.");

export const receiptUploadUrlBodySchema = z.object({
  fileName: z.string().min(1).max(200),
  mimeType: receiptMimeTypeSchema,
  sizeBytes: z.number().int().positive().max(MAX_RECEIPT_SIZE_BYTES, "Receipt must be 10 MB or smaller."),
});

// Pesos in centavos. The cap only stops a typo from storing an absurd figure.
const paymentAmountSchema = z.number().int().positive("Enter the amount.").max(1_000_000_000_00);

export const createSubmissionBodySchema = z.object({
  referenceNumber: z.string().trim().min(1, "Enter the reference number.").max(100),
  amountCents: paymentAmountSchema,
  s3Key: z.string().min(1),
  mimeType: receiptMimeTypeSchema,
});

export const submissionIdParamSchema = z.object({
  id: z.string().min(1),
});

export const approveSubmissionBodySchema = z.object({
  amountCents: paymentAmountSchema,
});

export const recordPaymentBodySchema = z.object({
  amountCents: paymentAmountSchema,
  referenceNumber: z.string().trim().max(100).optional(),
});

// The client sees this reason and acts on it, so a rejection always carries one.
export const rejectSubmissionBodySchema = z.object({
  note: z.string().trim().min(1, "Give the client a reason").max(500),
});

export const auditLogQuerySchema = z.object({
  /** Page backwards: entries strictly older than this time. */
  before: z.coerce.date().optional(),
});
