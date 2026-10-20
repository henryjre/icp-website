import test from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../lib/prisma.js";
import { generateInvoiceForMonth } from "./invoiceGeneration.js";

// Sentinel period far in the future so this can never collide with real
// billing data (the real first billing month is 2026-03, per the design
// spec). Also guarded against NODE_ENV=production so this test — which
// creates/deletes Invoice and SubscriptionConfig rows — can never run
// against a real database even if someone points a production .env at the
// test runner.
const YEAR = 2099;
const MONTH = 12;

test("generateInvoiceForMonth is idempotent for concurrent calls", async (t) => {
  if (process.env.NODE_ENV === "production") {
    t.skip("refusing to run against NODE_ENV=production (would mutate real billing data)");
    return;
  }

  await prisma.invoice.deleteMany({ where: { year: YEAR, month: MONTH } });
  const config = await prisma.subscriptionConfig.create({
    data: { amountCents: 500000, effectiveFrom: new Date("2026-01-01T00:00:00Z") },
  });

  try {
    // generateInvoiceForMonth's own mail notification (sendInvoiceGeneratedMail)
    // is already wrapped in a try/catch inside invoiceGeneration.ts that logs
    // and swallows failures rather than propagating them, so a missing/invalid
    // SMTP config in the test environment is safe. It is NOT a no-op if SMTP
    // env vars happen to be real (e.g. this suite is accidentally run with
    // production-like shared/.env), in which case a real email would be sent.
    // Not mocked here to avoid pulling in a mocking framework for one test;
    // the sentinel period + NODE_ENV guard above address the higher-severity
    // risk (real data destruction) directly.
    const [a, b] = await Promise.all([
      generateInvoiceForMonth(YEAR, MONTH),
      generateInvoiceForMonth(YEAR, MONTH),
    ]);

    assert.equal(a.id, b.id);

    const count = await prisma.invoice.count({ where: { year: YEAR, month: MONTH } });
    assert.equal(count, 1);
  } finally {
    await prisma.invoice.deleteMany({ where: { year: YEAR, month: MONTH } });
    await prisma.subscriptionConfig.delete({ where: { id: config.id } });
  }
});
