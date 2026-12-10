import type { Prisma } from "@prisma/client";

/** Receipt numbers count up across all payments; the year is when the money arrived, in Philippine time. */
export function receiptNumber(payment: { number: number; receivedAt: Date }): string {
  const manilaYear = new Date(payment.receivedAt.getTime() + 8 * 60 * 60 * 1000).getUTCFullYear();
  return `RCP-${manilaYear}-${String(payment.number).padStart(4, "0")}`;
}

/** How much of an invoice is covered. Overpayment shows as balance 0, never negative. */
export function invoiceBalance(amountCents: number, payments: { amountCents: number }[]) {
  const paidCents = payments.reduce((sum, payment) => sum + payment.amountCents, 0);
  return { paidCents, balanceCents: Math.max(0, amountCents - paidCents) };
}

/**
 * Records money confirmed as received and marks the invoice paid once its payments cover the total. Run it inside
 * the caller's transaction: the invoice row is locked first, so two approvals at once can't both see a partial
 * balance and leave a fully paid invoice open.
 */
export async function recordPayment(
  tx: Prisma.TransactionClient,
  input: { invoiceId: string; amountCents: number; referenceNumber?: string | null; submissionId?: string | null },
) {
  await tx.$queryRaw`SELECT "id" FROM "Invoice" WHERE "id" = ${input.invoiceId} FOR UPDATE`;

  const payment = await tx.payment.create({
    data: {
      invoiceId: input.invoiceId,
      amountCents: input.amountCents,
      referenceNumber: input.referenceNumber ?? null,
      submissionId: input.submissionId ?? null,
    },
  });

  const invoice = await tx.invoice.findUniqueOrThrow({ where: { id: input.invoiceId }, include: { payments: true } });
  const { paidCents, balanceCents } = invoiceBalance(invoice.amountCents, invoice.payments);

  let status = invoice.status;
  if (status === "Unpaid" && paidCents >= invoice.amountCents) {
    await tx.invoice.update({ where: { id: invoice.id }, data: { status: "Paid", paidAt: payment.receivedAt } });
    status = "Paid";
  }

  return { payment, invoice: { ...invoice, status }, paidCents, balanceCents };
}
