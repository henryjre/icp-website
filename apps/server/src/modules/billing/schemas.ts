import { z } from "zod";

export const superadminLoginBodySchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const markPaidParamsSchema = z.object({
  id: z.string().min(1),
});

const paymentMethodTypeSchema = z.enum(["Bank", "QRPh", "Ewallet"]);

export const createPaymentMethodBodySchema = z.object({
  type: paymentMethodTypeSchema,
  label: z.string().min(1),
  details: z.string().min(1),
  imageUrl: z.string().url().optional(),
  sortOrder: z.number().int().optional(),
});

export const updatePaymentMethodBodySchema = createPaymentMethodBodySchema.partial();

export const paymentMethodIdParamSchema = z.object({
  id: z.string().min(1),
});

export const updateSubscriptionBodySchema = z.object({
  amountCents: z.number().int().positive(),
});

export const uploadUrlBodySchema = z.object({
  fileName: z.string().min(1),
  mimeType: z.string().min(1),
});

export const setSiteAccessBodySchema = z.object({
  on: z.boolean(),
});

// HitPay payment-request creation (Task 5). The webhook route's body is
// intentionally NOT validated via this `validate` middleware pattern — it
// needs raw-body HMAC signature verification before any JSON-shape
// validation makes sense, so its payload shape is checked inline in the
// route handler after signature verification passes.
export const createPaymentRequestBodySchema = z.object({
  method: z.enum(["card", "gcash", "qrph", "instapay"]),
});
