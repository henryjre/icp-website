/**
 * Core HitPay webhook payload processing logic, extracted from the route
 * handler (which deals with raw-body signature verification — see
 * `hitpayWebhookAuth.ts` and `routes.ts`) so it can be unit-tested directly
 * against a real test database, without going through HTTP/HMAC concerns.
 *
 * ---------------------------------------------------------------------------
 * THE CORE INVARIANT THIS FILE EXISTS TO PROTECT
 * ---------------------------------------------------------------------------
 * This handler marks paid EXACTLY the invoice IDs recorded on the
 * `PaymentRequestSnapshot` at payment-request-creation time — never a fresh
 * "find all currently-unpaid invoices" query. The monthly invoice-generation
 * cron (`cron.ts`) can create a brand-new unpaid invoice in the window
 * between payment-request creation and webhook delivery; if this handler
 * re-queried "whatever's unpaid now" instead of trusting the snapshot, it
 * would incorrectly mark that new, never-paid-for invoice as paid too. See
 * `getUnpaidInvoicesSnapshot` in `invoiceGeneration.ts` for where the
 * snapshot is captured, and the race-condition test in
 * `hitpayWebhookHandler.test.ts` for the regression guard.
 *
 * ---------------------------------------------------------------------------
 * HitPay webhook payload shape (per Task 1 + direct doc verification)
 * ---------------------------------------------------------------------------
 * Confirmed via https://docs.hitpayapp.com/apis/guide/online-payments
 * (fetched live 2026-10-20): the webhook POST body (`payment_request.completed`
 * event, `Hitpay-Signature` header) is JSON with top-level `status`,
 * `reference_number`, `amount` (gross major-unit decimal string), and a
 * `payments` array. Each `payments[]` entry has `amount` (major-unit decimal
 * string, gross — same value as the top-level `amount` in the sample) and a
 * separate informational `fees` field (HitPay's own fee deducted from THEIR
 * side, not something we subtract here). We independently calculated and
 * stored our own `feeCents` on the snapshot at payment-request-creation time
 * (via `calculateHitPayFeeCents`) and requested `amount = totalAmountCents +
 * feeCents` from HitPay — so the webhook's confirmed gross amount, minus our
 * OWN stored `feeCents`, must equal the snapshot's `totalAmountCents`.
 */

import { prisma } from "../../lib/prisma.js";

export type ProcessWebhookOutcome = "paid" | "already_processed" | "unknown_reference" | "amount_mismatch";

interface HitPayWebhookPayment {
  amount?: unknown;
}

interface HitPayWebhookPayload {
  status?: unknown;
  reference_number?: unknown;
  payments?: unknown;
}

/**
 * Parses the confirmed gross amount (major-unit decimal, e.g. "100.00") off
 * the FIRST entry of the webhook's `payments` array, converting it to
 * integer centavos. Returns `null` if the shape doesn't match what's
 * expected (missing/empty `payments`, non-numeric amount, etc.) — callers
 * treat that the same as a mismatch, never guessing a fallback amount.
 */
function extractConfirmedAmountCents(payload: HitPayWebhookPayload): number | null {
  if (!Array.isArray(payload.payments) || payload.payments.length === 0) {
    return null;
  }

  const first = payload.payments[0] as HitPayWebhookPayment;
  if (typeof first.amount !== "string" && typeof first.amount !== "number") {
    return null;
  }

  const amountMajorUnits = Number(first.amount);
  if (!Number.isFinite(amountMajorUnits)) {
    return null;
  }

  return Math.round(amountMajorUnits * 100);
}

/**
 * Processes an already-signature-verified HitPay webhook payload whose
 * top-level `status` is "completed" — the route handler (`routes.ts`) is
 * responsible for raw-body HMAC verification AND the `status !== "completed"`
 * early-return (HitPay sends webhooks for other payment-request states too,
 * which this function doesn't need to see) BEFORE calling this. This
 * function still validates every field defensively, since webhook bodies
 * are untrusted JSON content regardless of signature validity.
 */
export async function processHitPayWebhookPayload(
  payload: unknown,
): Promise<{ outcome: ProcessWebhookOutcome }> {
  const body = (payload ?? {}) as HitPayWebhookPayload;

  const referenceNumber = typeof body.reference_number === "string" ? body.reference_number : undefined;
  if (!referenceNumber) {
    console.warn("HitPay webhook: completed payload missing reference_number — ignoring");
    return { outcome: "unknown_reference" };
  }

  const snapshot = await prisma.paymentRequestSnapshot.findUnique({
    where: { hitpayReferenceNumber: referenceNumber },
  });

  if (!snapshot) {
    console.warn(`HitPay webhook: no PaymentRequestSnapshot found for reference_number=${referenceNumber}`);
    return { outcome: "unknown_reference" };
  }

  // Fast-path idempotency check before the amount comparison below — a
  // redelivered webhook for an already-completed payment should short
  // circuit without even parsing the payload. This is NOT sufficient on its
  // own to guarantee idempotency under concurrent delivery: two concurrent
  // calls could both read `status: "Pending"` here before either commits.
  // The authoritative, race-safe check is the atomic conditional update
  // inside the transaction below.
  if (snapshot.status === "Completed") {
    return { outcome: "already_processed" };
  }

  const confirmedAmountCents = extractConfirmedAmountCents(body);
  const expectedGrossCents = snapshot.totalAmountCents + snapshot.feeCents;

  if (confirmedAmountCents === null || confirmedAmountCents !== expectedGrossCents) {
    console.error(
      `HitPay webhook amount mismatch for snapshot ${snapshot.id} (reference_number=${referenceNumber}): ` +
        `expected ${expectedGrossCents} centavos (totalAmountCents ${snapshot.totalAmountCents} + feeCents ${snapshot.feeCents}), ` +
        `got ${confirmedAmountCents === null ? "unparseable payload" : `${confirmedAmountCents} centavos`}`,
    );

    await prisma.billingAuditLogEntry.create({
      data: {
        action: "hitpay.payment_amount_mismatch",
        details:
          `Snapshot ${snapshot.id} (reference ${referenceNumber}): expected ${expectedGrossCents} centavos, ` +
          `got ${confirmedAmountCents === null ? "unparseable payload" : `${confirmedAmountCents} centavos`}. ` +
          `Invoices left untouched; flagged for manual review.`,
      },
    });

    return { outcome: "amount_mismatch" };
  }

  const transactionOutcome = await prisma.$transaction(async (tx) => {
    // Atomic conditional update: only succeeds (count === 1) if this
    // execution is the one that wins the race to flip the snapshot from
    // "not Completed" to "Completed". Under concurrent webhook redelivery
    // (HitPay is known to retry, and two app instances could both receive
    // the same delivery), two calls could both have read `status: "Pending"`
    // from the pre-transaction lookup above before either commits — this
    // `updateMany` with a `status: { not: "Completed" }` guard is what
    // actually prevents both from proceeding to double-write the invoice
    // mutation and the audit log row.
    const result = await tx.paymentRequestSnapshot.updateMany({
      where: { id: snapshot.id, status: { not: "Completed" } },
      data: { status: "Completed", completedAt: new Date() },
    });

    if (result.count === 0) {
      // Another concurrent delivery already completed this snapshot between
      // our pre-transaction lookup and this update — no-op, do not touch
      // invoices or write a second audit row.
      return { outcome: "already_processed" as const };
    }

    // Guard against the "two independent successful payments land against
    // overlapping invoices" case from the design spec (e.g. a client
    // double-clicks "Pay now" and completes both payment requests): only
    // flip invoices that are still Unpaid. If some snapshot invoices were
    // already Paid by the time this webhook landed (from an earlier or
    // overlapping payment's webhook), `count` will be less than
    // `snapshot.invoiceIds.length` — that must be flagged distinctly rather
    // than silently recorded as an ordinary successful payment, since a real
    // duplicate charge would otherwise be invisible in the audit trail.
    const invoiceUpdateResult = await tx.invoice.updateMany({
      where: { id: { in: snapshot.invoiceIds }, status: "Unpaid" },
      data: { status: "Paid", paidAt: new Date() },
    });

    if (invoiceUpdateResult.count !== snapshot.invoiceIds.length) {
      await tx.billingAuditLogEntry.create({
        data: {
          action: "hitpay.possible_duplicate_payment",
          details:
            `HitPay payment ${referenceNumber} (snapshot ${snapshot.id}): expected to mark ` +
            `${snapshot.invoiceIds.length} invoice(s) Paid (${snapshot.invoiceIds.join(", ")}) but only ` +
            `${invoiceUpdateResult.count} were still Unpaid — the rest were already Paid, likely from an ` +
            `earlier or overlapping payment covering the same invoice(s). This payment of ` +
            `${(expectedGrossCents / 100).toFixed(2)} PHP was confirmed by HitPay and the snapshot has been ` +
            `marked Completed, but a possible duplicate real-world charge may need a manual refund via ` +
            `HitPay's own dashboard. Flagged for manual review.`,
        },
      });

      return { outcome: "paid" as const };
    }

    await tx.billingAuditLogEntry.create({
      data: {
        action: "invoice.paid_via_hitpay",
        details:
          `HitPay payment ${referenceNumber} (snapshot ${snapshot.id}): ` +
          `${(expectedGrossCents / 100).toFixed(2)} PHP covering ${snapshot.invoiceIds.length} invoice(s) ` +
          `(${snapshot.invoiceIds.join(", ")})`,
      },
    });

    return { outcome: "paid" as const };
  });

  return { outcome: transactionOutcome.outcome };
}
