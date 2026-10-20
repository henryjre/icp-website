import { randomUUID } from "node:crypto";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { validate } from "../../middleware/validate.js";
import { HttpError } from "../../utils/httpError.js";
import { prisma } from "../../lib/prisma.js";
import { env } from "../../config/env.js";
import { createPresignedUploadUrl, createPublicObjectUrl, withS3EnvironmentRoot } from "../../lib/s3.js";
import {
  createPaymentMethodBodySchema,
  createPaymentRequestBodySchema,
  markPaidParamsSchema,
  paymentMethodIdParamSchema,
  setSiteAccessBodySchema,
  superadminLoginBodySchema,
  updatePaymentMethodBodySchema,
  updateSubscriptionBodySchema,
  uploadUrlBodySchema,
} from "./schemas.js";
import { signSuperadminToken, verifySuperadminCredentials } from "./superadminAuth.js";
import { superadminGuard } from "./superadminGuard.js";
import { getCurrentSubscriptionAmountCents, getOutstandingBalanceCents, getUnpaidInvoicesSnapshot } from "./invoiceGeneration.js";
import { isMaintenanceModeOn, setMaintenanceMode } from "./killSwitch.js";
import { getCachedDoStats } from "./doStats.js";
import { renderInvoicePdf, renderStatementPdf } from "./pdf.js";
import { calculateHitPayFeeCents, createHitPayPaymentRequest } from "./hitpayClient.js";
import { verifyHitPaySignature } from "./hitpayWebhookAuth.js";
import { processHitPayWebhookPayload } from "./hitpayWebhookHandler.js";

export const billingRouter = Router();

const INVALID_CREDENTIALS_MESSAGE = "Invalid credentials";

function sanitizeFileName(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, "_");
}

const superadminLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { message: "Too many login attempts. Try again later." },
});

billingRouter.post(
  "/admin/login",
  superadminLoginLimiter,
  validate({ body: superadminLoginBodySchema }),
  asyncHandler(async (req, res) => {
    const { email, password } = req.body;

    const valid = await verifySuperadminCredentials(email, password);
    if (!valid) {
      return res.status(401).json({ message: INVALID_CREDENTIALS_MESSAGE });
    }

    return res.json({ token: signSuperadminToken() });
  }),
);

// ---------------------------------------------------------------------------
// Public routes
// ---------------------------------------------------------------------------

function getNextBillingDate(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() + 1, 1);
}

billingRouter.get(
  "/overview",
  asyncHandler(async (_req, res) => {
    const [outstandingBalanceCents, paymentMethods, lastPaidInvoice] = await Promise.all([
      getOutstandingBalanceCents(),
      prisma.paymentMethod.findMany({ orderBy: { sortOrder: "asc" } }),
      prisma.invoice.findFirst({
        where: { status: "Paid" },
        orderBy: { paidAt: "desc" },
        select: { paidAt: true },
      }),
    ]);

    return res.json({
      outstandingBalanceCents,
      nextBillingDate: getNextBillingDate(),
      paymentMethods,
      lastPaymentReceivedAt: lastPaidInvoice?.paidAt ?? null,
    });
  }),
);

billingRouter.get(
  "/invoices",
  asyncHandler(async (_req, res) => {
    const invoices = await prisma.invoice.findMany({
      orderBy: [{ year: "desc" }, { month: "desc" }],
    });

    return res.json({ items: invoices, total: invoices.length });
  }),
);

// Registered before /invoices/:id/pdf: both routes share the same
// /invoices/<segment>/pdf shape, and Express matches in registration
// order, so this literal path must come first or it would be shadowed by
// the :id route (which would 404 looking up an invoice with id="statement").
billingRouter.get(
  "/invoices/statement/pdf",
  asyncHandler(async (_req, res) => {
    const unpaidInvoices = await prisma.invoice.findMany({
      where: { status: "Unpaid" },
      orderBy: [{ year: "asc" }, { month: "asc" }],
    });

    const pdfBytes = await renderStatementPdf(
      unpaidInvoices.map((invoice) => ({
        year: invoice.year,
        month: invoice.month,
        amountCents: invoice.amountCents,
      })),
    );

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", 'attachment; filename="statement-outstanding-balance.pdf"');
    return res.send(Buffer.from(pdfBytes));
  }),
);

billingRouter.get(
  "/invoices/:id/pdf",
  validate({ params: markPaidParamsSchema }),
  asyncHandler(async (req, res) => {
    const invoice = await prisma.invoice.findUnique({ where: { id: req.params.id } });
    if (!invoice) {
      throw new HttpError(404, "Invoice not found");
    }

    const pdfBytes = await renderInvoicePdf({
      year: invoice.year,
      month: invoice.month,
      amountCents: invoice.amountCents,
      status: invoice.status,
      paidAt: invoice.paidAt,
    });

    const fileName = `invoice-${invoice.year}-${String(invoice.month).padStart(2, "0")}.pdf`;

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    return res.send(Buffer.from(pdfBytes));
  }),
);

// ---------------------------------------------------------------------------
// DigitalOcean infra stats (Task 7): public, cached, rate-limited.
// Never exposes the DO API token; degrades to 503 on upstream failure.
// ---------------------------------------------------------------------------

const doStatsLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { message: "Too many requests. Try again later." },
});

billingRouter.get(
  "/do-stats",
  doStatsLimiter,
  asyncHandler(async (_req, res) => {
    try {
      const stats = await getCachedDoStats();
      return res.json(stats);
    } catch (error) {
      console.error("Failed to fetch DigitalOcean stats", error instanceof Error ? error.message : error);
      throw new HttpError(503, "Infrastructure stats are temporarily unavailable");
    }
  }),
);

// ---------------------------------------------------------------------------
// HitPay payment-request creation + webhook confirmation (Task 5)
// ---------------------------------------------------------------------------

// Separate, lower budget than doStatsLimiter: each call makes a real HitPay
// API call (creates a live payment request), unlike the cached /do-stats
// endpoint, so it must not share that limiter's budget.
const hitpayPayCreateLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { message: "Too many requests. Try again later." },
});

function billingAppBaseUrl(): string {
  return (env.PUBLIC_SITE_URL ?? env.VITE_PUBLIC_SITE_URL ?? "http://localhost:5173").replace(/\/+$/, "");
}

billingRouter.post(
  "/pay/create",
  hitpayPayCreateLimiter,
  validate({ body: createPaymentRequestBodySchema }),
  asyncHandler(async (req, res) => {
    const { method } = req.body;

    const { invoiceIds, totalCents } = await getUnpaidInvoicesSnapshot();
    if (invoiceIds.length === 0) {
      throw new HttpError(400, "No unpaid invoices — nothing to pay");
    }

    const feeCents = calculateHitPayFeeCents(method, totalCents);

    // Generate the reference number up front (Node's built-in
    // crypto.randomUUID() — no new ID-generation library introduced; this
    // is deliberately distinct from Prisma's own cuid()-generated `id` on
    // the row, since the id-vs-placeholder approach would otherwise force a
    // create-then-update sequence and risk two concurrent requests racing
    // on a shared placeholder value against the `@unique` constraint).
    // Create the snapshot row BEFORE calling HitPay, so if the HitPay call
    // fails below, there's never a dangling "pending, no real HitPay
    // request" assumption with no way to detect it.
    const referenceNumber = randomUUID();
    const snapshot = await prisma.paymentRequestSnapshot.create({
      data: {
        hitpayReferenceNumber: referenceNumber,
        invoiceIds,
        totalAmountCents: totalCents,
        feeCents,
        method,
        status: "Pending",
      },
    });

    try {
      const { checkoutUrl } = await createHitPayPaymentRequest({
        method,
        amountCents: totalCents + feeCents,
        referenceNumber,
        redirectUrl: `${billingAppBaseUrl()}/pay?payment_request_id=${encodeURIComponent(referenceNumber)}`,
      });

      return res.json({ checkoutUrl });
    } catch (error) {
      // The snapshot must never be left dangling in "Pending" with no
      // corresponding real HitPay payment request — mark it Failed so it's
      // visibly dead rather than silently waiting for a webhook that will
      // never arrive.
      await prisma.paymentRequestSnapshot.update({
        where: { id: snapshot.id },
        data: { status: "Failed" },
      });
      console.error("Failed to create HitPay payment request", error instanceof Error ? error.message : error);
      throw new HttpError(502, "Failed to create payment request. Please try again.");
    }
  }),
);

billingRouter.post(
  "/webhooks/hitpay",
  asyncHandler(async (req, res) => {
    const signatureHeader = req.header("Hitpay-Signature");
    const rawBody = req.rawBody;

    if (!rawBody || !verifyHitPaySignature(rawBody, signatureHeader, env.HITPAY_WEBHOOK_SALT)) {
      console.warn("HitPay webhook: signature verification failed");
      return res.status(401).end();
    }

    const body = req.body as { status?: unknown };

    // HitPay sends webhooks for other payment-request states too (per Task
    // 1's research) — this handler only acts on "completed".
    if (body?.status !== "completed") {
      return res.status(200).end();
    }

    await processHitPayWebhookPayload(body);

    // Always 200 on a signature-verified, completed-status payload — even
    // on amount_mismatch/unknown_reference — so HitPay doesn't retry a
    // payload that will never resolve differently. Those cases are flagged
    // via logging/audit log, not via an HTTP error status.
    return res.status(200).end();
  }),
);

// ---------------------------------------------------------------------------
// Superadmin routes
// ---------------------------------------------------------------------------

billingRouter.post(
  "/admin/invoices/:id/mark-paid",
  superadminGuard,
  validate({ params: markPaidParamsSchema }),
  asyncHandler(async (req, res) => {
    const invoice = await prisma.invoice.findUnique({ where: { id: req.params.id } });
    if (!invoice) {
      throw new HttpError(404, "Invoice not found");
    }

    const updated = await prisma.invoice.update({
      where: { id: invoice.id },
      data: { status: "Paid", paidAt: new Date() },
    });

    await prisma.billingAuditLogEntry.create({
      data: {
        action: "invoice.marked_paid",
        details: `Invoice ${invoice.year}-${invoice.month}`,
      },
    });

    return res.json(updated);
  }),
);

billingRouter.get(
  "/admin/payment-methods",
  superadminGuard,
  asyncHandler(async (_req, res) => {
    const items = await prisma.paymentMethod.findMany({ orderBy: { sortOrder: "asc" } });
    return res.json({ items, total: items.length });
  }),
);

billingRouter.post(
  "/admin/payment-methods",
  superadminGuard,
  validate({ body: createPaymentMethodBodySchema }),
  asyncHandler(async (req, res) => {
    const paymentMethod = await prisma.paymentMethod.create({ data: req.body });

    await prisma.billingAuditLogEntry.create({
      data: {
        action: "payment_method.created",
        details: `${paymentMethod.type}: ${paymentMethod.label}`,
      },
    });

    return res.status(201).json(paymentMethod);
  }),
);

billingRouter.patch(
  "/admin/payment-methods/:id",
  superadminGuard,
  validate({ params: paymentMethodIdParamSchema, body: updatePaymentMethodBodySchema }),
  asyncHandler(async (req, res) => {
    const existing = await prisma.paymentMethod.findUnique({ where: { id: req.params.id } });
    if (!existing) {
      throw new HttpError(404, "Payment method not found");
    }

    const updated = await prisma.paymentMethod.update({
      where: { id: req.params.id },
      data: req.body,
    });

    await prisma.billingAuditLogEntry.create({
      data: {
        action: "payment_method.updated",
        details: `${updated.type}: ${updated.label}`,
      },
    });

    return res.json(updated);
  }),
);

billingRouter.delete(
  "/admin/payment-methods/:id",
  superadminGuard,
  validate({ params: paymentMethodIdParamSchema }),
  asyncHandler(async (req, res) => {
    const existing = await prisma.paymentMethod.findUnique({ where: { id: req.params.id } });
    if (!existing) {
      throw new HttpError(404, "Payment method not found");
    }

    await prisma.paymentMethod.delete({ where: { id: req.params.id } });

    await prisma.billingAuditLogEntry.create({
      data: {
        action: "payment_method.deleted",
        details: `${existing.type}: ${existing.label}`,
      },
    });

    return res.status(204).send();
  }),
);

billingRouter.post(
  "/admin/payment-methods/upload-url",
  superadminGuard,
  validate({ body: uploadUrlBodySchema }),
  asyncHandler(async (req, res) => {
    const { fileName, mimeType } = req.body;
    const key = withS3EnvironmentRoot(`billing/payment-methods/${Date.now()}-${sanitizeFileName(fileName)}`);

    const uploadUrl = await createPresignedUploadUrl({ key, mimeType, acl: "public-read" });
    const publicUrl = createPublicObjectUrl(key);

    return res.json({ uploadUrl, publicUrl });
  }),
);

billingRouter.put(
  "/admin/subscription",
  superadminGuard,
  validate({ body: updateSubscriptionBodySchema }),
  asyncHandler(async (req, res) => {
    const { amountCents } = req.body;

    const config = await prisma.subscriptionConfig.create({
      data: { amountCents, effectiveFrom: new Date() },
    });

    await prisma.billingAuditLogEntry.create({
      data: {
        action: "subscription.amount_changed",
        details: `New monthly amount: ${(amountCents / 100).toFixed(2)} PHP (effective next billing cycle)`,
      },
    });

    return res.status(201).json(config);
  }),
);

billingRouter.get(
  "/admin/subscription",
  superadminGuard,
  asyncHandler(async (_req, res) => {
    const amountCents = await getCurrentSubscriptionAmountCents();
    return res.json({ amountCents });
  }),
);

// ---------------------------------------------------------------------------
// Kill switch: production-wide maintenance mode (Task 6)
// ---------------------------------------------------------------------------

billingRouter.get(
  "/admin/site-access",
  superadminGuard,
  asyncHandler(async (_req, res) => {
    return res.json({ on: await isMaintenanceModeOn() });
  }),
);

billingRouter.post(
  "/admin/site-access",
  superadminGuard,
  validate({ body: setSiteAccessBodySchema }),
  asyncHandler(async (req, res) => {
    const { on } = req.body;

    await setMaintenanceMode(on);

    await prisma.billingAuditLogEntry.create({
      data: {
        action: on ? "site_access.blocked" : "site_access.unblocked",
        details: on ? "Production site access blocked (kill switch engaged)" : "Production site access restored",
      },
    });

    return res.json({ on });
  }),
);

// ---------------------------------------------------------------------------
// Invoice PDF export + audit log listing (Task 8)
// ---------------------------------------------------------------------------

billingRouter.get(
  "/admin/invoices/:id/pdf",
  superadminGuard,
  validate({ params: markPaidParamsSchema }),
  asyncHandler(async (req, res) => {
    const invoice = await prisma.invoice.findUnique({ where: { id: req.params.id } });
    if (!invoice) {
      throw new HttpError(404, "Invoice not found");
    }

    const pdfBytes = await renderInvoicePdf({
      year: invoice.year,
      month: invoice.month,
      amountCents: invoice.amountCents,
      status: invoice.status,
      paidAt: invoice.paidAt,
    });

    const fileName = `invoice-${invoice.year}-${String(invoice.month).padStart(2, "0")}.pdf`;

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    return res.send(Buffer.from(pdfBytes));
  }),
);

billingRouter.get(
  "/admin/audit-log",
  superadminGuard,
  asyncHandler(async (_req, res) => {
    const items = await prisma.billingAuditLogEntry.findMany({
      orderBy: { occurredAt: "desc" },
      take: 50,
    });

    return res.json({ items, total: items.length });
  }),
);
