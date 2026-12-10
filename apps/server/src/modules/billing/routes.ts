import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { validate } from "../../middleware/validate.js";
import { HttpError } from "../../utils/httpError.js";
import { prisma } from "../../lib/prisma.js";
import { sendPaymentConfirmedMail, sendPaymentRejectedMail } from "../../lib/mail.js";
import {
  createPresignedDownloadUrl,
  createPresignedUploadUrl,
  createPublicObjectUrl,
  objectSize,
  removeObject,
  withS3EnvironmentRoot,
} from "../../lib/s3.js";
import {
  approveSubmissionBodySchema,
  createPaymentMethodBodySchema,
  recordPaymentBodySchema,
  createSubmissionBodySchema,
  MAX_RECEIPT_SIZE_BYTES,
  markPaidParamsSchema,
  paymentMethodIdParamSchema,
  receiptUploadUrlBodySchema,
  rejectSubmissionBodySchema,
  setSiteAccessBodySchema,
  submissionIdParamSchema,
  superadminLoginBodySchema,
  updatePaymentMethodBodySchema,
  updateSubscriptionBodySchema,
  auditLogQuerySchema,
  uploadUrlBodySchema,
} from "./schemas.js";
import { signSuperadminToken, verifySuperadminCredentials } from "./superadminAuth.js";
import { superadminGuard } from "./superadminGuard.js";
import { billingClientGuard } from "./billingClientGuard.js";
import { generateDueInvoices, getOutstandingBalanceCents, invoiceYearsByAmount, readLineItems } from "./invoiceGeneration.js";
import { isMaintenanceModeOn, setMaintenanceMode } from "./killSwitch.js";
import { getCachedDoStats } from "./doStats.js";
import { env } from "../../config/env.js";
import { renderInvoicePdf, renderPaymentReceiptPdf, renderStatementPdf } from "./pdf.js";
import { invoiceBalance, receiptNumber, recordPayment } from "./payments.js";
import { nextInvoiceDate, periodLabel } from "./period.js";

export const billingRouter = Router();

const INVALID_CREDENTIALS_MESSAGE = "Invalid credentials";

const PAYMENT_SELECT = { id: true, number: true, amountCents: true, receivedAt: true, referenceNumber: true } as const;
const peso = (cents: number) => `${(cents / 100).toFixed(2)} PHP`;

type PaymentRow = { id: string; number: number; amountCents: number; receivedAt: Date; referenceNumber: string | null };

/** An invoice as the pages show it: what's been paid, what's left, and each payment with its receipt number. */
function withBalance<T extends { amountCents: number; payments: PaymentRow[] }>(invoice: T) {
  return {
    ...invoice,
    ...invoiceBalance(invoice.amountCents, invoice.payments),
    payments: invoice.payments.map((payment) => ({ ...payment, receiptNumber: receiptNumber(payment) })),
  };
}

async function sendInvoicePdf(res: import("express").Response, id: string) {
  const invoice = await prisma.invoice.findUnique({
    where: { id },
    include: { payments: { select: PAYMENT_SELECT, orderBy: { number: "asc" } } },
  });
  if (!invoice) throw new HttpError(404, "Invoice not found");

  const pdfBytes = await renderInvoicePdf(
    {
      year: invoice.year,
      month: invoice.month,
      amountCents: invoice.amountCents,
      items: readLineItems(invoice.items),
      status: invoice.status,
      paidAt: invoice.paidAt,
      payments: invoice.payments.map((p) => ({ amountCents: p.amountCents, receivedAt: p.receivedAt, receiptNumber: receiptNumber(p) })),
    },
    await prisma.paymentMethod.findMany({ orderBy: { sortOrder: "asc" }, select: { label: true, details: true } }),
  );

  const fileName = `invoice-${invoice.year}-${String(invoice.month).padStart(2, "0")}.pdf`;
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
  return res.send(Buffer.from(pdfBytes));
}

/** A payment's receipt: the payment, its invoice, and what had been paid toward it up to and including this one. */
async function receiptFor(paymentId: string) {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId }, include: { invoice: true } });
  if (!payment) throw new HttpError(404, "Payment not found");
  const earlier = await prisma.payment.aggregate({
    _sum: { amountCents: true },
    where: { invoiceId: payment.invoiceId, number: { lte: payment.number } },
  });
  const data = {
    receiptNumber: receiptNumber(payment),
    receivedAt: payment.receivedAt,
    amountCents: payment.amountCents,
    referenceNumber: payment.referenceNumber,
    invoice: { year: payment.invoice.year, month: payment.invoice.month, amountCents: payment.invoice.amountCents },
    paidToDateCents: earlier._sum.amountCents ?? payment.amountCents,
  };
  return { data, pdf: await renderPaymentReceiptPdf(data) };
}

/** Emails the client their receipt. Never blocks or fails the request: the payment is already saved. */
function notifyPaymentConfirmed(paymentId: string) {
  receiptFor(paymentId)
    .then(({ data, pdf }) => sendPaymentConfirmedMail(data, pdf))
    .catch((error) => console.error("Failed to send the payment confirmation email", error instanceof Error ? error.message : error));
}

function balanceNote(balanceCents: number) {
  return balanceCents === 0 ? "invoice paid in full" : `${peso(balanceCents)} left`;
}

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
// Client routes: ICP admin accounts (and the superadmin) only, see billingClientGuard
// ---------------------------------------------------------------------------

billingRouter.get(
  "/overview",
  billingClientGuard,
  asyncHandler(async (_req, res) => {
    const [outstandingBalanceCents, paymentMethods, lastPayment] = await Promise.all([
      getOutstandingBalanceCents(),
      prisma.paymentMethod.findMany({ orderBy: { sortOrder: "asc" } }),
      prisma.payment.findFirst({ orderBy: { receivedAt: "desc" }, select: { receivedAt: true } }),
    ]);

    return res.json({
      outstandingBalanceCents,
      nextBillingDate: nextInvoiceDate(),
      paymentMethods,
      lastPaymentReceivedAt: lastPayment?.receivedAt ?? null,
    });
  }),
);

billingRouter.get(
  "/invoices",
  billingClientGuard,
  asyncHandler(async (_req, res) => {
    const invoices = await prisma.invoice.findMany({
      orderBy: [{ year: "desc" }, { month: "desc" }],
      include: {
        submissions: {
          select: { id: true, status: true, referenceNumber: true, amountCents: true, reviewNote: true, submittedAt: true, reviewedAt: true },
          orderBy: { submittedAt: "desc" },
        },
        payments: { select: PAYMENT_SELECT, orderBy: { number: "asc" } },
      },
    });

    return res.json({ items: invoices.map(withBalance), total: invoices.length });
  }),
);

// Registered before /invoices/:id/pdf: both routes share the same
// /invoices/<segment>/pdf shape, and Express matches in registration
// order, so this literal path must come first or it would be shadowed by
// the :id route (which would 404 looking up an invoice with id="statement").
billingRouter.get(
  "/invoices/statement/pdf",
  billingClientGuard,
  asyncHandler(async (_req, res) => {
    const unpaidInvoices = await prisma.invoice.findMany({
      where: { status: "Unpaid" },
      orderBy: [{ year: "asc" }, { month: "asc" }],
      include: { payments: { select: { amountCents: true } } },
    });

    // Each line is what's still owed on that invoice, so a partly paid year shows its remaining balance.
    const pdfBytes = await renderStatementPdf(
      unpaidInvoices.map((invoice) => ({
        year: invoice.year,
        month: invoice.month,
        amountCents: invoiceBalance(invoice.amountCents, invoice.payments).balanceCents,
      })),
      await prisma.paymentMethod.findMany({ orderBy: { sortOrder: "asc" }, select: { label: true, details: true } }),
    );

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", 'attachment; filename="statement-outstanding-balance.pdf"');
    return res.send(Buffer.from(pdfBytes));
  }),
);

billingRouter.get(
  "/invoices/:id/pdf",
  billingClientGuard,
  validate({ params: markPaidParamsSchema }),
  asyncHandler((req, res) => sendInvoicePdf(res, req.params.id)),
);

billingRouter.get(
  "/payments/:id/receipt/pdf",
  billingClientGuard,
  validate({ params: markPaidParamsSchema }),
  asyncHandler(async (req, res) => {
    const { data, pdf } = await receiptFor(req.params.id);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="receipt-${data.receiptNumber}.pdf"`);
    return res.send(Buffer.from(pdf));
  }),
);

// ---------------------------------------------------------------------------
// Manual payments: the client pays outside the site, then submits the
// reference number and a receipt here for the superadmin to check.
// ---------------------------------------------------------------------------

const paymentSubmitLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { message: "Too many requests. Try again later." },
});

const EXPIRED_RECEIPT = "Your receipt upload expired. Attach it again and resubmit.";

function receiptKeyPrefix(invoiceId: string): string {
  return withS3EnvironmentRoot(`billing/receipts/${invoiceId}/`);
}

async function loadUnpaidInvoice(id: string) {
  const invoice = await prisma.invoice.findUnique({ where: { id } });
  if (!invoice) throw new HttpError(404, "Invoice not found");
  if (invoice.status === "Paid") throw new HttpError(409, "This invoice is already paid.");
  return invoice;
}

billingRouter.post(
  "/invoices/:id/receipt-upload-url",
  billingClientGuard,
  paymentSubmitLimiter,
  validate({ params: markPaidParamsSchema, body: receiptUploadUrlBodySchema }),
  asyncHandler(async (req, res) => {
    const invoice = await loadUnpaidInvoice(req.params.id);
    const { fileName, mimeType } = req.body;
    const s3Key = `${receiptKeyPrefix(invoice.id)}${Date.now()}-${sanitizeFileName(fileName)}`;

    const uploadUrl = await createPresignedUploadUrl({ key: s3Key, mimeType });
    // Unclaimed receipts are removed by the hourly pending-upload sweep (stages/uploads.ts).
    await prisma.pendingUpload.create({ data: { s3Key } });

    return res.json({ uploadUrl, s3Key });
  }),
);

billingRouter.post(
  "/invoices/:id/submissions",
  billingClientGuard,
  paymentSubmitLimiter,
  validate({ params: markPaidParamsSchema, body: createSubmissionBodySchema }),
  asyncHandler(async (req, res) => {
    const invoice = await loadUnpaidInvoice(req.params.id);
    const { referenceNumber, amountCents, s3Key, mimeType } = req.body;

    if (!s3Key.startsWith(receiptKeyPrefix(invoice.id))) {
      throw new HttpError(400, EXPIRED_RECEIPT);
    }

    const size = await objectSize(s3Key);
    if (size === null) {
      throw new HttpError(400, "The receipt didn't finish uploading. Attach it again and resubmit.");
    }
    if (size > MAX_RECEIPT_SIZE_BYTES) {
      await removeObject(s3Key);
      await prisma.pendingUpload.deleteMany({ where: { s3Key } });
      throw new HttpError(400, "Receipt must be 10 MB or smaller.");
    }

    const submission = await prisma.$transaction(async (tx) => {
      // Claim the upload; none left means it was never issued or the sweep already removed it.
      const claimed = await tx.pendingUpload.deleteMany({ where: { s3Key } });
      if (claimed.count !== 1) throw new HttpError(400, EXPIRED_RECEIPT);

      const created = await tx.paymentSubmission.create({
        data: { invoiceId: invoice.id, referenceNumber, amountCents, receiptS3Key: s3Key, receiptMimeType: mimeType },
      });
      await tx.billingAuditLogEntry.create({
        data: {
          action: "payment.submitted",
          details: `${periodLabel(invoice.year, invoice.month)}: reference ${referenceNumber}, ${peso(amountCents)}`,
        },
      });
      return created;
    });

    return res.status(201).json({
      id: submission.id,
      status: submission.status,
      referenceNumber: submission.referenceNumber,
      amountCents: submission.amountCents,
      submittedAt: submission.submittedAt,
    });
  }),
);

// ---------------------------------------------------------------------------
// DigitalOcean infra stats (Task 7): signed-in only, cached, rate-limited.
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
  billingClientGuard,
  doStatsLimiter,
  asyncHandler(async (_req, res) => {
    try {
      const stats = await getCachedDoStats();
      return res.json({ ...stats, spacesIncludedBytes: env.SPACES_INCLUDED_GB * 1024 ** 3 });
    } catch (error) {
      console.error("Failed to fetch DigitalOcean stats", error instanceof Error ? error.message : error);
      throw new HttpError(503, "Infrastructure stats are temporarily unavailable");
    }
  }),
);

// ---------------------------------------------------------------------------
// Superadmin routes
// ---------------------------------------------------------------------------

// A payment the client made without reporting it here (or a part of one): the superadmin records what arrived.
billingRouter.post(
  "/admin/invoices/:id/payments",
  superadminGuard,
  validate({ params: markPaidParamsSchema, body: recordPaymentBodySchema }),
  asyncHandler(async (req, res) => {
    const { amountCents, referenceNumber } = req.body as { amountCents: number; referenceNumber?: string };
    const invoice = await prisma.invoice.findUnique({ where: { id: req.params.id } });
    if (!invoice) throw new HttpError(404, "Invoice not found");
    if (invoice.status === "Paid") throw new HttpError(409, "This invoice is already paid in full.");

    const result = await prisma.$transaction(async (tx) => {
      const recorded = await recordPayment(tx, { invoiceId: invoice.id, amountCents, referenceNumber: referenceNumber || null });
      await tx.billingAuditLogEntry.create({
        data: {
          action: "payment.recorded",
          details: `${periodLabel(invoice.year, invoice.month)}: ${peso(amountCents)} recorded by hand${referenceNumber ? `, reference ${referenceNumber}` : ""}; ${balanceNote(recorded.balanceCents)}`,
        },
      });
      return recorded;
    });

    notifyPaymentConfirmed(result.payment.id);
    return res.status(201).json({ paymentId: result.payment.id, status: result.invoice.status, paidCents: result.paidCents, balanceCents: result.balanceCents });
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

    const items: { label: string; amountCents: number }[] = req.body.items;
    const amountCents = items.reduce((sum, item) => sum + item.amountCents, 0);
    const config = await prisma.subscriptionConfig.create({
      data: { amountCents, items, effectiveFrom: new Date() },
    });

    const breakdown = items.map((item) => `${item.label} ${(item.amountCents / 100).toFixed(2)}`).join(", ");
    await prisma.billingAuditLogEntry.create({
      data: {
        action: "subscription.amount_changed",
        details: `New yearly amount: ${(amountCents / 100).toFixed(2)} PHP (${breakdown}); effective next billing cycle`,
      },
    });

    // On first setup (or after billing was stuck without an amount) a year is already due: bill it now rather than at
    // the next hourly check. Invoices that exist keep their amount, so this never re-bills a year.
    await generateDueInvoices().catch((error) => console.error("Invoice generation after amount change failed", error));

    return res.status(201).json(config);
  }),
);

billingRouter.get(
  "/admin/subscription",
  superadminGuard,
  asyncHandler(async (_req, res) => {
    // null until the first amount is set, so the page can show its setup state instead of an error.
    const config = await prisma.subscriptionConfig.findFirst({ orderBy: { effectiveFrom: "desc" } });
    return res.json({ amountCents: config?.amountCents ?? null, items: config ? readLineItems(config.items) : null });
  }),
);

billingRouter.get(
  "/admin/subscription/history",
  superadminGuard,
  asyncHandler(async (_req, res) => {
    const [configs, invoices] = await Promise.all([
      prisma.subscriptionConfig.findMany({ orderBy: { effectiveFrom: "desc" } }),
      prisma.invoice.findMany({ select: { year: true, createdAt: true } }),
    ]);
    const years = invoiceYearsByAmount(configs, invoices);

    return res.json({
      items: configs.map((config) => ({
        id: config.id,
        amountCents: config.amountCents,
        items: readLineItems(config.items),
        effectiveFrom: config.effectiveFrom,
        invoiceYears: years.get(config.id) ?? [],
      })),
    });
  }),
);

// ---------------------------------------------------------------------------
// Payment submissions: superadmin review
// ---------------------------------------------------------------------------

billingRouter.get(
  "/admin/submissions",
  superadminGuard,
  asyncHandler(async (_req, res) => {
    const submissions = await prisma.paymentSubmission.findMany({
      orderBy: { submittedAt: "desc" },
      take: 100,
      include: {
        invoice: { select: { id: true, year: true, month: true, amountCents: true, status: true, payments: { select: { amountCents: true } } } },
      },
    });

    const items = await Promise.all(
      submissions.map(async ({ receiptS3Key, invoice: { payments, ...invoice }, ...submission }) => ({
        ...submission,
        invoice: { ...invoice, ...invoiceBalance(invoice.amountCents, payments) },
        receiptUrl: await createPresignedDownloadUrl(receiptS3Key),
      })),
    );

    return res.json({ items, total: items.length });
  }),
);

billingRouter.post(
  "/admin/submissions/:id/approve",
  superadminGuard,
  validate({ params: submissionIdParamSchema, body: approveSubmissionBodySchema }),
  asyncHandler(async (req, res) => {
    // What actually arrived, as the superadmin saw it in the account; it can differ from what the client typed.
    const { amountCents } = req.body as { amountCents: number };

    const result = await prisma.$transaction(async (tx) => {
      const reviewed = await tx.paymentSubmission.updateMany({
        where: { id: req.params.id, status: "Pending" },
        data: { status: "Approved", reviewedAt: new Date() },
      });
      if (reviewed.count !== 1) throw new HttpError(409, "This payment was already reviewed, or no longer exists.");

      const submission = await tx.paymentSubmission.findUniqueOrThrow({ where: { id: req.params.id }, include: { invoice: true } });
      const recorded = await recordPayment(tx, {
        invoiceId: submission.invoiceId,
        amountCents,
        referenceNumber: submission.referenceNumber,
        submissionId: submission.id,
      });
      await tx.billingAuditLogEntry.create({
        data: {
          action: "payment.approved",
          details: `${periodLabel(submission.invoice.year, submission.invoice.month)}: reference ${submission.referenceNumber}, ${peso(amountCents)} received; ${balanceNote(recorded.balanceCents)}`,
        },
      });
      return { submission, ...recorded };
    });

    notifyPaymentConfirmed(result.payment.id);
    return res.json({ id: result.submission.id, status: "Approved", invoiceStatus: result.invoice.status, balanceCents: result.balanceCents });
  }),
);

billingRouter.post(
  "/admin/submissions/:id/reject",
  superadminGuard,
  validate({ params: submissionIdParamSchema, body: rejectSubmissionBodySchema }),
  asyncHandler(async (req, res) => {
    const note: string = req.body.note;

    const submission = await prisma.$transaction(async (tx) => {
      const reviewed = await tx.paymentSubmission.updateMany({
        where: { id: req.params.id, status: "Pending" },
        data: { status: "Rejected", reviewedAt: new Date(), reviewNote: note },
      });
      if (reviewed.count !== 1) throw new HttpError(409, "This payment was already reviewed, or no longer exists.");

      const rejected = await tx.paymentSubmission.findUniqueOrThrow({
        where: { id: req.params.id },
        include: { invoice: true },
      });
      await tx.billingAuditLogEntry.create({
        data: {
          action: "payment.rejected",
          details: `${periodLabel(rejected.invoice.year, rejected.invoice.month)}: reference ${rejected.referenceNumber} (${note})`,
        },
      });
      return rejected;
    });

    // The rejection is saved either way; a mail outage only costs the email, and the client still sees it on the site.
    sendPaymentRejectedMail({
      invoiceId: submission.invoiceId,
      year: submission.invoice.year,
      month: submission.invoice.month,
      amountCents: submission.invoice.amountCents,
      referenceNumber: submission.referenceNumber,
      submittedAt: submission.submittedAt,
      reason: note,
    }).catch((error) => console.error("Failed to send the payment rejected email", error instanceof Error ? error.message : error));

    return res.json({ id: submission.id, status: "Rejected" });
  }),
);

// ---------------------------------------------------------------------------
// Kill switch: production-wide maintenance mode (Task 6)
// ---------------------------------------------------------------------------

billingRouter.get(
  "/admin/site-access",
  superadminGuard,
  asyncHandler(async (_req, res) => {
    const [on, history] = await Promise.all([
      isMaintenanceModeOn(),
      prisma.billingAuditLogEntry.findMany({
        where: { action: { in: ["site_access.blocked", "site_access.unblocked"] } },
        orderBy: { occurredAt: "desc" },
        take: 5,
        select: { id: true, action: true, occurredAt: true },
      }),
    ]);
    return res.json({ on, history: history.map((entry) => ({ id: entry.id, blocked: entry.action === "site_access.blocked", at: entry.occurredAt })) });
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
  asyncHandler((req, res) => sendInvoicePdf(res, req.params.id)),
);

billingRouter.get(
  "/admin/audit-log",
  superadminGuard,
  validate({ query: auditLogQuerySchema }),
  asyncHandler(async (req, res) => {
    const { before } = req.query as { before?: Date };
    const PAGE = 50;
    const rows = await prisma.billingAuditLogEntry.findMany({
      where: before ? { occurredAt: { lt: before } } : undefined,
      orderBy: { occurredAt: "desc" },
      take: PAGE + 1, // one extra tells us whether an older page exists
    });
    const items = rows.slice(0, PAGE);

    return res.json({ items, total: items.length, hasMore: rows.length > PAGE });
  }),
);
