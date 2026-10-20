import test from "node:test";
import assert from "node:assert/strict";
import { calculateHitPayFeeCents } from "./hitpayClient.js";

test("card fee is 3% + 15 pesos", () => {
  // 10000 cents = PHP 100.00 base; fee = 3% of 10000 + 1500 = 300 + 1500 = 1800
  assert.equal(calculateHitPayFeeCents("card", 10000), 1800);
});

test("qrph fee uses the higher of percent or flat", () => {
  // small amount: 1% of 100 cents = 1 cent, flat is 2000 cents -> flat wins
  assert.equal(calculateHitPayFeeCents("qrph", 100), 2000);
  // large amount: 1% of 1000000 cents (PHP 10,000) = 10000 cents, flat is 2000 -> percent wins
  assert.equal(calculateHitPayFeeCents("qrph", 1000000), 10000);
});

test("gcash fee is a flat percentage with no flat-fee floor", () => {
  assert.equal(calculateHitPayFeeCents("gcash", 10000), 230); // 2.3% of 10000
});

test("instapay fee uses the higher of percent or flat", () => {
  // small amount: 1.5% of 100 cents = 1.5 cents -> flat (3500) wins
  assert.equal(calculateHitPayFeeCents("instapay", 100), 3500);
  // large amount: 1.5% of 1000000 cents (PHP 10,000) = 15000 cents -> percent wins
  assert.equal(calculateHitPayFeeCents("instapay", 1000000), 15000);
});
