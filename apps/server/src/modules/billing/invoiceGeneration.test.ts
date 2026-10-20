import test from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../lib/prisma.js";
import { generateInvoiceForMonth } from "./invoiceGeneration.js";

test("generateInvoiceForMonth is idempotent for concurrent calls", async () => {
  await prisma.invoice.deleteMany({ where: { year: 2026, month: 3 } });
  const config = await prisma.subscriptionConfig.create({
    data: { amountCents: 500000, effectiveFrom: new Date("2026-01-01T00:00:00Z") },
  });

  try {
    const [a, b] = await Promise.all([
      generateInvoiceForMonth(2026, 3),
      generateInvoiceForMonth(2026, 3),
    ]);

    assert.equal(a.id, b.id);

    const count = await prisma.invoice.count({ where: { year: 2026, month: 3 } });
    assert.equal(count, 1);
  } finally {
    await prisma.invoice.deleteMany({ where: { year: 2026, month: 3 } });
    await prisma.subscriptionConfig.delete({ where: { id: config.id } });
  }
});
