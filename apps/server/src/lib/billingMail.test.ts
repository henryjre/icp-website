import test from "node:test";
import assert from "node:assert/strict";
import { paymentConfirmedMail, paymentRejectedMail } from "./mail.js";

test("paymentRejectedMail names the invoice and reason, links to Pay, and escapes client text", () => {
  const mail = paymentRejectedMail({
    invoiceId: "inv_1",
    year: 2026,
    month: 4,
    amountCents: 3_000_000,
    referenceNumber: "<b>ref</b>",
    submittedAt: new Date("2026-12-10T16:31:00Z"),
    reason: "Amount didn't match & was short",
  });
  assert.match(mail.subject, /INV-2026-04/);
  assert.match(mail.text, /Reason: Amount didn't match & was short/);
  assert.match(mail.text, /\/pay\?invoice=inv_1/);
  assert.match(mail.text, /PHP 30,000\.00/);
  assert.match(mail.html, /&lt;b&gt;ref&lt;\/b&gt;/);
  assert.match(mail.html, /didn&#39;t match &amp; was short/);
  assert.doesNotMatch(mail.html, /<b>ref<\/b>/);
});

test("paymentConfirmedMail says what's left, or that the invoice is paid in full", () => {
  const base = {
    receiptNumber: "RCP-2026-0001",
    receivedAt: new Date("2026-05-02T03:00:00Z"),
    amountCents: 1_500_000,
    referenceNumber: "<ref>",
    invoice: { year: 2026, month: 4, amountCents: 3_000_000 },
  };
  const partial = paymentConfirmedMail({ ...base, paidToDateCents: 1_500_000 });
  assert.match(partial.subject, /Payment received for INV-2026-04/);
  assert.match(partial.text, /PHP 15,000\.00 is still due/);
  assert.match(partial.text, /Reference: <ref>/);
  assert.match(partial.html, /&lt;ref&gt;/);

  const full = paymentConfirmedMail({ ...base, paidToDateCents: 3_000_000 });
  assert.match(full.subject, /INV-2026-04 is paid in full/);
  assert.match(full.text, /paid in full/);
});
