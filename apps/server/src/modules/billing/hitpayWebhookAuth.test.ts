import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { verifyHitPaySignature } from "./hitpayWebhookAuth.js";

const SALT = "test-salt-value";

test("accepts a correctly signed raw body", () => {
  const body = Buffer.from(JSON.stringify({ status: "completed" }));
  const signature = createHmac("sha256", SALT).update(body).digest("hex");
  assert.equal(verifyHitPaySignature(body, signature, SALT), true);
});

test("rejects a tampered body", () => {
  const body = Buffer.from(JSON.stringify({ status: "completed" }));
  const signature = createHmac("sha256", SALT).update(body).digest("hex");
  const tamperedBody = Buffer.from(JSON.stringify({ status: "completed", amount: 999999 }));
  assert.equal(verifyHitPaySignature(tamperedBody, signature, SALT), false);
});

test("rejects a missing signature header", () => {
  const body = Buffer.from(JSON.stringify({ status: "completed" }));
  assert.equal(verifyHitPaySignature(body, undefined, SALT), false);
});
