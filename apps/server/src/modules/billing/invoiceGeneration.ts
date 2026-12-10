import type { Invoice } from "@prisma/client";
import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { sendInvoiceGeneratedMail } from "../../lib/mail.js";
import { BILLING_START_MONTH, dueBillingYears } from "./period.js";

export interface LineItem {
  label: string;
  amountCents: number;
}

// The items stored on a SubscriptionConfig or Invoice, or null for rows from before line items existed.
export function readLineItems(value: Prisma.JsonValue | null): LineItem[] | null {
  return Array.isArray(value) && value.length > 0 ? (value as unknown as LineItem[]) : null;
}

async function getCurrentSubscription() {
  const config = await prisma.subscriptionConfig.findFirst({
    orderBy: { effectiveFrom: "desc" },
  });

  if (!config) {
    throw new Error("No SubscriptionConfig row found — subscription amount has not been seeded");
  }

  return config;
}

export async function getCurrentSubscriptionAmountCents(): Promise<number> {
  return (await getCurrentSubscription()).amountCents;
}

// Creates the invoice for the billing year starting April `year`; returns the existing one if it's already there.
export async function generateInvoiceForYear(year: number): Promise<Invoice> {
  const month = BILLING_START_MONTH;
  const config = await getCurrentSubscription();
  const amountCents = config.amountCents;

  let invoice: Invoice;
  try {
    invoice = await prisma.invoice.create({
      // Snapshot the items so later price changes never rewrite this invoice's breakdown.
      data: { year, month, amountCents, items: config.items ?? Prisma.JsonNull, status: "Unpaid" },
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

// Creates every invoice that is due by now and missing, so a server that was down on April 30 catches up.
export async function generateDueInvoices(now = new Date()): Promise<Invoice[]> {
  const invoices: Invoice[] = [];
  for (const year of dueBillingYears(now)) invoices.push(await generateInvoiceForYear(year));
  return invoices;
}

/** What's still owed: each unpaid invoice's total less the payments already confirmed toward it. */
export async function getOutstandingBalanceCents(): Promise<number> {
  const unpaid = await prisma.invoice.findMany({
    where: { status: "Unpaid" },
    select: { amountCents: true, payments: { select: { amountCents: true } } },
  });
  return unpaid.reduce((sum, invoice) => sum + Math.max(0, invoice.amountCents - invoice.payments.reduce((s, p) => s + p.amountCents, 0)), 0);
}

/**
 * Which invoice years each subscription amount was billed for. An invoice takes the amount in force when it was
 * created, so it belongs to the newest amount set at or before its createdAt.
 */
export function invoiceYearsByAmount(
  configs: { id: string; effectiveFrom: Date }[],
  invoices: { year: number; createdAt: Date }[],
): Map<string, number[]> {
  const newestFirst = [...configs].sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime());
  const years = new Map(configs.map((c) => [c.id, [] as number[]]));
  for (const invoice of invoices) {
    const config = newestFirst.find((c) => c.effectiveFrom <= invoice.createdAt);
    if (config) years.get(config.id)!.push(invoice.year);
  }
  for (const list of years.values()) list.sort((a, b) => a - b);
  return years;
}
