import test from "node:test";
import assert from "node:assert/strict";
import { renderInvoicePdf } from "./pdf.js";

test("renderInvoicePdf produces a non-empty PDF buffer", async () => {
  const bytes = await renderInvoicePdf({ year: 2026, month: 3, amountCents: 500000, status: "Unpaid", paidAt: null });
  assert.ok(bytes.length > 0);
  assert.equal(String.fromCharCode(...bytes.slice(0, 5)), "%PDF-");
});
