import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../lib/prisma.js";
import { processHitPayWebhookPayload } from "./hitpayWebhookHandler.js";

// Sentinel years far in the future so these invoices can never collide with
// real billing data (the real first billing month is 2026-03, per the
// design spec). Also guarded against NODE_ENV=production below so this
// suite — which creates/deletes Invoice, PaymentRequestSnapshot, and
// BillingAuditLogEntry rows — can never run against a real database even if
// someone points a production .env at the test runner.
const YEAR_A = 2097;
const YEAR_B = 2098;
const YEAR_C = 2099;
const MONTH = 11;

function skipIfProduction(t: TestContext): boolean {
  if (process.env.NODE_ENV === "production") {
    t.skip("refusing to run against NODE_ENV=production (would mutate real billing data)");
    return true;
  }
  return false;
}

async function cleanup(): Promise<void> {
  // Scoped to year AND month (not just year) — `invoiceGeneration.test.ts`
  // uses its own sentinel invoices at year 2099/month 12 concurrently (the
  // test runner runs test files in parallel processes), and a year-only
  // filter here would delete that file's in-flight rows out from under it.
  await prisma.invoice.deleteMany({ where: { year: { in: [YEAR_A, YEAR_B, YEAR_C] }, month: MONTH } });
  await prisma.paymentRequestSnapshot.deleteMany({ where: { hitpayReferenceNumber: { startsWith: "test-ref-" } } });
  // Audit log rows are never updated/deleted by the handler itself (by
  // design — it's an append-only trail), so this suite must clean up its
  // own rows itself, or stale rows from a previous run would inflate the
  // audit-log count assertions below across repeated test runs.
  await prisma.billingAuditLogEntry.deleteMany({ where: { details: { contains: "test-ref-" } } });
}

function completedPayload(referenceNumber: string, grossAmountCents: number) {
  return {
    status: "completed",
    reference_number: referenceNumber,
    amount: (grossAmountCents / 100).toFixed(2),
    payments: [
      {
        id: "payment_test",
        status: "succeeded",
        amount: (grossAmountCents / 100).toFixed(2),
        fees: "0.00",
      },
    ],
  };
}

test("processHitPayWebhookPayload: happy path marks snapshotted invoices Paid", async (t) => {
  if (skipIfProduction(t)) return;
  await cleanup();

  try {
    const invoiceA = await prisma.invoice.create({
      data: { year: YEAR_A, month: MONTH, amountCents: 100000, status: "Unpaid" },
    });
    const invoiceB = await prisma.invoice.create({
      data: { year: YEAR_B, month: MONTH, amountCents: 50000, status: "Unpaid" },
    });

    const totalAmountCents = invoiceA.amountCents + invoiceB.amountCents;
    const feeCents = 1500;
    const referenceNumber = "test-ref-happy-path";

    const snapshot = await prisma.paymentRequestSnapshot.create({
      data: {
        hitpayReferenceNumber: referenceNumber,
        invoiceIds: [invoiceA.id, invoiceB.id],
        totalAmountCents,
        feeCents,
        method: "card",
        status: "Pending",
      },
    });

    const result = await processHitPayWebhookPayload(
      completedPayload(referenceNumber, totalAmountCents + feeCents),
    );

    assert.equal(result.outcome, "paid");

    const [updatedA, updatedB, updatedSnapshot] = await Promise.all([
      prisma.invoice.findUniqueOrThrow({ where: { id: invoiceA.id } }),
      prisma.invoice.findUniqueOrThrow({ where: { id: invoiceB.id } }),
      prisma.paymentRequestSnapshot.findUniqueOrThrow({ where: { id: snapshot.id } }),
    ]);

    assert.equal(updatedA.status, "Paid");
    assert.ok(updatedA.paidAt);
    assert.equal(updatedB.status, "Paid");
    assert.ok(updatedB.paidAt);
    assert.equal(updatedSnapshot.status, "Completed");
    assert.ok(updatedSnapshot.completedAt);

    const auditEntries = await prisma.billingAuditLogEntry.findMany({
      where: { action: "invoice.paid_via_hitpay", details: { contains: snapshot.id } },
    });
    assert.equal(auditEntries.length, 1);
  } finally {
    await cleanup();
  }
});

// THE RACE-CONDITION TEST — the single most important test in this task.
// The invoice-generation cron fires hourly and could create a brand-new
// unpaid invoice in the window between payment-request creation and webhook
// delivery. The webhook handler MUST mark paid exactly the invoices
// recorded in the snapshot at creation time — never a live "find all
// currently-unpaid invoices" query — or it will incorrectly mark a
// never-paid-for invoice as paid.
test("processHitPayWebhookPayload: race condition — a new unpaid invoice created after the snapshot is NOT marked paid", async (t) => {
  if (skipIfProduction(t)) return;
  await cleanup();

  try {
    // Invoices A and B are unpaid at the moment the (simulated) payment
    // request was created, and are captured into the snapshot.
    const invoiceA = await prisma.invoice.create({
      data: { year: YEAR_A, month: MONTH, amountCents: 100000, status: "Unpaid" },
    });
    const invoiceB = await prisma.invoice.create({
      data: { year: YEAR_B, month: MONTH, amountCents: 50000, status: "Unpaid" },
    });

    const totalAmountCents = invoiceA.amountCents + invoiceB.amountCents;
    const feeCents = 1500;
    const referenceNumber = "test-ref-race-condition";

    const snapshot = await prisma.paymentRequestSnapshot.create({
      data: {
        hitpayReferenceNumber: referenceNumber,
        invoiceIds: [invoiceA.id, invoiceB.id],
        totalAmountCents,
        feeCents,
        method: "card",
        status: "Pending",
      },
    });

    // Simulate the invoice-generation cron firing mid-flow: a brand new
    // unpaid invoice C appears AFTER the snapshot was taken, but BEFORE the
    // webhook is processed. This invoice was never part of the payment the
    // customer made.
    const invoiceC = await prisma.invoice.create({
      data: { year: YEAR_C, month: MONTH, amountCents: 75000, status: "Unpaid" },
    });

    const result = await processHitPayWebhookPayload(
      completedPayload(referenceNumber, totalAmountCents + feeCents),
    );

    assert.equal(result.outcome, "paid");

    const [updatedA, updatedB, updatedC] = await Promise.all([
      prisma.invoice.findUniqueOrThrow({ where: { id: invoiceA.id } }),
      prisma.invoice.findUniqueOrThrow({ where: { id: invoiceB.id } }),
      prisma.invoice.findUniqueOrThrow({ where: { id: invoiceC.id } }),
    ]);

    assert.equal(updatedA.status, "Paid", "snapshotted invoice A must be marked paid");
    assert.equal(updatedB.status, "Paid", "snapshotted invoice B must be marked paid");
    assert.equal(
      updatedC.status,
      "Unpaid",
      "invoice C (created after the snapshot, simulating the cron racing the payment) must remain Unpaid — " +
        "a handler that re-queries 'all unpaid invoices' instead of trusting the snapshot would wrongly mark this Paid",
    );

    await prisma.invoice.deleteMany({ where: { id: invoiceC.id } });
    void snapshot;
  } finally {
    await cleanup();
  }
});

test("processHitPayWebhookPayload: idempotency — processing the same completed payload twice is a no-op the second time", async (t) => {
  if (skipIfProduction(t)) return;
  await cleanup();

  try {
    const invoiceA = await prisma.invoice.create({
      data: { year: YEAR_A, month: MONTH, amountCents: 100000, status: "Unpaid" },
    });

    const totalAmountCents = invoiceA.amountCents;
    const feeCents = 1500;
    const referenceNumber = "test-ref-idempotency";

    await prisma.paymentRequestSnapshot.create({
      data: {
        hitpayReferenceNumber: referenceNumber,
        invoiceIds: [invoiceA.id],
        totalAmountCents,
        feeCents,
        method: "gcash",
        status: "Pending",
      },
    });

    const payload = completedPayload(referenceNumber, totalAmountCents + feeCents);

    const first = await processHitPayWebhookPayload(payload);
    assert.equal(first.outcome, "paid");

    const second = await processHitPayWebhookPayload(payload);
    assert.equal(second.outcome, "already_processed");

    // Must not double-write the audit log on the redelivered webhook.
    const auditEntries = await prisma.billingAuditLogEntry.findMany({
      where: { action: "invoice.paid_via_hitpay", details: { contains: referenceNumber } },
    });
    assert.equal(auditEntries.length, 1);

    const updatedA = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceA.id } });
    assert.equal(updatedA.status, "Paid");
  } finally {
    await cleanup();
  }
});

// THE CONCURRENCY TEST — exercises genuine concurrent execution (via
// Promise.all), not just sequential redelivery (the idempotency test above
// already covers that). HitPay is known to retry webhook deliveries, and
// two app instances could both receive the same delivery at nearly the same
// time. Two concurrent calls could both read `status: "Pending"` from the
// pre-transaction lookup before either commits; the atomic conditional
// `updateMany` guard (`status: { not: "Completed" }`) inside the
// transaction is what must ensure only one of them actually proceeds to
// mark invoices paid and write the audit log row.
test("processHitPayWebhookPayload: concurrent redelivery only processes once", async (t) => {
  if (skipIfProduction(t)) return;
  await cleanup();

  try {
    const invoiceA = await prisma.invoice.create({
      data: { year: YEAR_A, month: MONTH, amountCents: 100000, status: "Unpaid" },
    });

    const totalAmountCents = invoiceA.amountCents;
    const feeCents = 1500;
    const referenceNumber = "test-ref-concurrency";

    await prisma.paymentRequestSnapshot.create({
      data: {
        hitpayReferenceNumber: referenceNumber,
        invoiceIds: [invoiceA.id],
        totalAmountCents,
        feeCents,
        method: "card",
        status: "Pending",
      },
    });

    const payload = completedPayload(referenceNumber, totalAmountCents + feeCents);

    const [resultOne, resultTwo] = await Promise.all([
      processHitPayWebhookPayload(payload),
      processHitPayWebhookPayload(payload),
    ]);

    const outcomes = [resultOne.outcome, resultTwo.outcome].sort();
    assert.deepEqual(
      outcomes,
      ["already_processed", "paid"],
      "exactly one concurrent call must win and process the payment; the other must detect the race and no-op",
    );

    const updatedA = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceA.id } });
    assert.equal(updatedA.status, "Paid", "invoice must end up Paid exactly once, not left Unpaid or double-processed");

    const auditEntries = await prisma.billingAuditLogEntry.findMany({
      where: { action: "invoice.paid_via_hitpay", details: { contains: referenceNumber } },
    });
    assert.equal(
      auditEntries.length,
      1,
      "exactly one invoice.paid_via_hitpay audit row must exist, never two from a lost idempotency race",
    );
  } finally {
    await cleanup();
  }
});

test("processHitPayWebhookPayload: amount mismatch leaves invoices untouched and logs to the audit log", async (t) => {
  if (skipIfProduction(t)) return;
  await cleanup();

  try {
    const invoiceA = await prisma.invoice.create({
      data: { year: YEAR_A, month: MONTH, amountCents: 100000, status: "Unpaid" },
    });

    const totalAmountCents = invoiceA.amountCents;
    const feeCents = 1500;
    const referenceNumber = "test-ref-amount-mismatch";

    const snapshot = await prisma.paymentRequestSnapshot.create({
      data: {
        hitpayReferenceNumber: referenceNumber,
        invoiceIds: [invoiceA.id],
        totalAmountCents,
        feeCents,
        method: "qrph",
        status: "Pending",
      },
    });

    // Confirmed amount is short by 1 peso (100 centavos) vs. what's expected.
    const wrongAmountCents = totalAmountCents + feeCents - 100;

    const result = await processHitPayWebhookPayload(completedPayload(referenceNumber, wrongAmountCents));

    assert.equal(result.outcome, "amount_mismatch");

    const [updatedA, updatedSnapshot] = await Promise.all([
      prisma.invoice.findUniqueOrThrow({ where: { id: invoiceA.id } }),
      prisma.paymentRequestSnapshot.findUniqueOrThrow({ where: { id: snapshot.id } }),
    ]);

    assert.equal(updatedA.status, "Unpaid", "invoice must NOT be marked paid on an amount mismatch");
    assert.equal(updatedSnapshot.status, "Pending", "snapshot must NOT be marked Completed on an amount mismatch");

    const auditEntries = await prisma.billingAuditLogEntry.findMany({
      where: { action: "hitpay.payment_amount_mismatch", details: { contains: snapshot.id } },
    });
    assert.equal(auditEntries.length, 1, "mismatch must be written to the audit log with a distinct action");
  } finally {
    await cleanup();
  }
});

test("processHitPayWebhookPayload: unknown reference number is acknowledged without mutating anything", async (t) => {
  if (skipIfProduction(t)) return;
  await cleanup();

  try {
    const result = await processHitPayWebhookPayload(completedPayload("test-ref-does-not-exist", 12345));
    assert.equal(result.outcome, "unknown_reference");
  } finally {
    await cleanup();
  }
});

// THE DOUBLE-PAYMENT TEST — the design spec explicitly requires that a
// second payment whose snapshot invoices are already Paid (e.g. a client
// double-clicks "Pay now" and completes both payment requests) be "detected
// as nothing left to mark, rather than double-processed." This simulates
// invoice A already being Paid by an earlier/overlapping payment (out of
// band, not via this handler) by the time THIS webhook — for a *different*
// snapshot that also covers invoice A — is processed.
test("processHitPayWebhookPayload: second payment against an already-Paid invoice is flagged, not double-processed", async (t) => {
  if (skipIfProduction(t)) return;
  await cleanup();

  try {
    const invoiceA = await prisma.invoice.create({
      data: { year: YEAR_A, month: MONTH, amountCents: 100000, status: "Unpaid" },
    });

    const totalAmountCents = invoiceA.amountCents;
    const feeCents = 1500;
    const referenceNumber = "test-ref-double-payment";

    const snapshot = await prisma.paymentRequestSnapshot.create({
      data: {
        hitpayReferenceNumber: referenceNumber,
        invoiceIds: [invoiceA.id],
        totalAmountCents,
        feeCents,
        method: "card",
        status: "Pending",
      },
    });

    // Simulate an earlier/overlapping payment already having succeeded for
    // invoice A, out-of-band from this handler (e.g. a different snapshot's
    // webhook landed first). Record a fixed paidAt so we can assert it is
    // NOT clobbered by this second webhook below.
    const earlierPaidAt = new Date("2097-11-01T00:00:00.000Z");
    await prisma.invoice.update({
      where: { id: invoiceA.id },
      data: { status: "Paid", paidAt: earlierPaidAt },
    });

    const result = await processHitPayWebhookPayload(
      completedPayload(referenceNumber, totalAmountCents + feeCents),
    );

    // HitPay did confirm a real completed payment for this snapshot, so the
    // snapshot itself is still marked Completed (this webhook must not be
    // reprocessed on redelivery) — but the audit trail must distinguish this
    // from an ordinary successful payment.
    assert.equal(result.outcome, "paid");

    const [updatedA, updatedSnapshot] = await Promise.all([
      prisma.invoice.findUniqueOrThrow({ where: { id: invoiceA.id } }),
      prisma.paymentRequestSnapshot.findUniqueOrThrow({ where: { id: snapshot.id } }),
    ]);

    assert.equal(updatedA.status, "Paid");
    assert.equal(
      updatedA.paidAt?.getTime(),
      earlierPaidAt.getTime(),
      "the already-Paid invoice's paidAt must not be silently clobbered by this second webhook",
    );
    assert.equal(updatedSnapshot.status, "Completed");

    const duplicateAuditEntries = await prisma.billingAuditLogEntry.findMany({
      where: { action: "hitpay.possible_duplicate_payment", details: { contains: snapshot.id } },
    });
    assert.equal(
      duplicateAuditEntries.length,
      1,
      "a distinct duplicate-payment audit action must be written when a snapshot invoice was already Paid",
    );

    const ordinaryAuditEntries = await prisma.billingAuditLogEntry.findMany({
      where: { action: "invoice.paid_via_hitpay", details: { contains: snapshot.id } },
    });
    assert.equal(
      ordinaryAuditEntries.length,
      0,
      "this must NOT also write an ordinary invoice.paid_via_hitpay row — the audit trail must not look like a normal successful payment",
    );
  } finally {
    await cleanup();
  }
});
