import type { Invoice } from "@prisma/client";
import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { sendInvoiceGeneratedMail } from "../../lib/mail.js";

const BACKFILL_START_YEAR = 2026;
const BACKFILL_START_MONTH = 3; // March 2026

export async function getCurrentSubscriptionAmountCents(): Promise<number> {
  const config = await prisma.subscriptionConfig.findFirst({
    orderBy: { effectiveFrom: "desc" },
  });

  if (!config) {
    throw new Error("No SubscriptionConfig row found — subscription amount has not been seeded");
  }

  return config.amountCents;
}

export async function generateInvoiceForMonth(year: number, month: number): Promise<Invoice> {
  const amountCents = await getCurrentSubscriptionAmountCents();

  let invoice: Invoice;
  try {
    invoice = await prisma.invoice.create({
      data: { year, month, amountCents, status: "Unpaid" },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const existing = await prisma.invoice.findUnique({
        where: { year_month: { year, month } },
      });
      if (existing) {
        return existing;
      }
    }
    throw error;
  }

  // Only reached when this call created the row (not on P2002 recovery), so
  // idempotent re-runs never re-send the notification. Best-effort: a mail
  // failure must not fail invoice generation.
  try {
    await sendInvoiceGeneratedMail({ year, month, amountCents });
  } catch (error) {
    console.error("Failed to send invoice generated notification", error);
  }

  return invoice;
}

export async function backfillInvoicesSinceMarch2026(): Promise<Invoice[]> {
  const now = new Date();
  const invoices: Invoice[] = [];

  let year = BACKFILL_START_YEAR;
  let month = BACKFILL_START_MONTH;

  while (year < now.getFullYear() || (year === now.getFullYear() && month <= now.getMonth() + 1)) {
    invoices.push(await generateInvoiceForMonth(year, month));

    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }

  return invoices;
}

export async function getOutstandingBalanceCents(): Promise<number> {
  const result = await prisma.invoice.aggregate({
    _sum: { amountCents: true },
    where: { status: "Unpaid" },
  });

  return result._sum.amountCents ?? 0;
}

/**
 * Snapshots the invoices that are unpaid *right now*, for use when creating
 * a HitPay payment request. This snapshot (invoice IDs + total) is stored on
 * the `PaymentRequestSnapshot` row and is what the webhook handler later
 * marks paid — NOT a fresh "find all unpaid invoices" query run again at
 * webhook time. That distinction matters: the monthly invoice-generation
 * cron (`cron.ts`) can create a brand-new unpaid invoice in the window
 * between payment-request creation and webhook delivery, and a webhook
 * handler that re-queries "whatever's unpaid now" would incorrectly mark
 * that new, never-paid-for invoice as paid too. See hitpayWebhookHandler.ts.
 */
export async function getUnpaidInvoicesSnapshot(): Promise<{ invoiceIds: string[]; totalCents: number }> {
  const unpaid = await prisma.invoice.findMany({ where: { status: "Unpaid" }, select: { id: true, amountCents: true } });
  return {
    invoiceIds: unpaid.map((i) => i.id),
    totalCents: unpaid.reduce((sum, i) => sum + i.amountCents, 0),
  };
}
