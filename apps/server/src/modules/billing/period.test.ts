import test from "node:test";
import assert from "node:assert/strict";
import { dueBillingYears, invoiceIssueDate, nextInvoiceDate, periodLabel } from "./period.js";

test("invoices are issued on April 30", () => {
  const d = invoiceIssueDate(2026);
  assert.deepEqual([d.getFullYear(), d.getMonth() + 1, d.getDate()], [2026, 4, 30]);
});

test("dueBillingYears starts at 2026 and adds a year each April 30", () => {
  assert.deepEqual(dueBillingYears(new Date(2026, 3, 29, 23)), []);
  assert.deepEqual(dueBillingYears(new Date(2026, 3, 30)), [2026]);
  assert.deepEqual(dueBillingYears(new Date(2027, 3, 29)), [2026]);
  assert.deepEqual(dueBillingYears(new Date(2028, 4, 1)), [2026, 2027, 2028]);
});

test("nextInvoiceDate is the coming April 30", () => {
  assert.equal(nextInvoiceDate(new Date(2026, 11, 10)).getTime(), invoiceIssueDate(2027).getTime());
  assert.equal(nextInvoiceDate(new Date(2027, 1, 1)).getTime(), invoiceIssueDate(2027).getTime());
  assert.equal(nextInvoiceDate(new Date(2025, 5, 1)).getTime(), invoiceIssueDate(2026).getTime());
});

test("periodLabel spans April to March", () => {
  assert.equal(periodLabel(2026, 4), "April 2026 – March 2027");
  assert.equal(periodLabel(2026, 4, true), "Apr 2026 – Mar 2027");
});
