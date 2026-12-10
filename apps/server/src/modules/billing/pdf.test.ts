import test from "node:test";
import assert from "node:assert/strict";
import { renderInvoicePdf, renderPaymentReceiptPdf } from "./pdf.js";

test("renderInvoicePdf produces a non-empty PDF buffer", async () => {
  const bytes = await renderInvoicePdf({ year: 2026, month: 4, amountCents: 500000, status: "Unpaid", paidAt: null });
  assert.ok(bytes.length > 0);
  assert.equal(String.fromCharCode(...bytes.slice(0, 5)), "%PDF-");
});

test("renderInvoicePdf draws one row per line item", async () => {
  const items = [
    { label: "Server hosting", amountCents: 1800000 },
    { label: "Website maintenance", amountCents: 1000000 },
  ];
  const withItems = await renderInvoicePdf({ year: 2026, month: 4, amountCents: 2800000, items, status: "Unpaid", paidAt: null });
  const without = await renderInvoicePdf({ year: 2026, month: 4, amountCents: 2800000, status: "Unpaid", paidAt: null });
  assert.equal(String.fromCharCode(...withItems.slice(0, 5)), "%PDF-");
  assert.notEqual(withItems.length, without.length);
});

test("renderInvoicePdf lists payments for a partly paid invoice", async () => {
  const base = { year: 2026, month: 4, amountCents: 3000000, status: "Unpaid", paidAt: null };
  const open = await renderInvoicePdf(base);
  const partly = await renderInvoicePdf({ ...base, payments: [{ amountCents: 1500000, receivedAt: new Date("2026-05-02"), receiptNumber: "RCP-2026-0001" }] });
  assert.equal(String.fromCharCode(...partly.slice(0, 5)), "%PDF-");
  assert.notEqual(partly.length, open.length);
});

test("renderPaymentReceiptPdf produces a PDF", async () => {
  const bytes = await renderPaymentReceiptPdf({
    receiptNumber: "RCP-2026-0001",
    receivedAt: new Date("2026-05-02"),
    amountCents: 1500000,
    referenceNumber: "1234 5678",
    invoice: { year: 2026, month: 4, amountCents: 3000000 },
    paidToDateCents: 1500000,
  });
  assert.equal(String.fromCharCode(...bytes.slice(0, 5)), "%PDF-");
});
