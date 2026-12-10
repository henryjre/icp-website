import test from "node:test";
import assert from "node:assert/strict";
import { invoiceYearsByAmount } from "./invoiceGeneration.js";

test("each invoice year belongs to the amount in force when the invoice was created", () => {
  const configs = [
    { id: "first", effectiveFrom: new Date("2026-03-01") },
    { id: "raise", effectiveFrom: new Date("2027-02-01") },
    { id: "unused", effectiveFrom: new Date("2027-03-01") }, // replaced again before any invoice
  ];
  const invoices = [
    { year: 2027, createdAt: new Date("2027-04-30") },
    { year: 2026, createdAt: new Date("2026-04-30") },
    { year: 2025, createdAt: new Date("2026-01-01") }, // before any amount: belongs to none
  ];
  const years = invoiceYearsByAmount(configs, invoices);
  assert.deepEqual(years.get("first"), [2026]);
  assert.deepEqual(years.get("raise"), []);
  assert.deepEqual(years.get("unused"), [2027]);
});
