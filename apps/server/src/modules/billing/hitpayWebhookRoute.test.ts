/**
 * HTTP-level regression test for the real `/api/billing/webhooks/hitpay`
 * Express route — proving the raw-body capture (app.ts) + signature header
 * check (hitpayWebhookAuth.ts) + route wiring (routes.ts) work together over
 * real HTTP, not just as isolated unit tests.
 *
 * `hitpayWebhookAuth.test.ts` tests `verifyHitPaySignature` directly (pure
 * function, no HTTP). `hitpayWebhookHandler.test.ts` tests
 * `processHitPayWebhookPayload` directly (bypasses HTTP and the signature
 * gate entirely). Neither proves the actual route, mounted in the real app
 * with real Express JSON body parsing and the real raw-body `verify`
 * callback, still rejects unsigned/tampered requests and accepts
 * correctly-signed ones. This file closes that gap.
 *
 * Uses a `status` other than "completed" so the request short-circuits
 * before reaching `processHitPayWebhookPayload`'s business logic (already
 * covered elsewhere) — the point here is proving the signature gate itself,
 * not re-testing webhook processing.
 */

import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import type { AddressInfo } from "node:net";
import { env } from "../../config/env.js";
import { createApp } from "../../app.js";

function skipIfProduction(t: TestContext): boolean {
  if (process.env.NODE_ENV === "production") {
    t.skip("refusing to run against NODE_ENV=production");
    return true;
  }
  return false;
}

test("POST /api/billing/webhooks/hitpay: signature gate over real HTTP", async (t) => {
  if (skipIfProduction(t)) return;

  const app = createApp();
  const server = app.listen(0);

  try {
    await new Promise<void>((resolve, reject) => {
      server.once("listening", () => resolve());
      server.once("error", reject);
    });

    const { port } = server.address() as AddressInfo;
    const url = `http://localhost:${port}/api/billing/webhooks/hitpay`;

    // "pending" (not "completed") so a correctly-signed request short-circuits
    // right after the signature check, without touching
    // processHitPayWebhookPayload or the database at all.
    const bodyString = JSON.stringify({ status: "pending", reference_number: "test-ref-route-level" });
    const bodyBuffer = Buffer.from(bodyString);
    const correctSignature = createHmac("sha256", env.HITPAY_WEBHOOK_SALT).update(bodyBuffer).digest("hex");

    await t.test("correctly signed request is accepted (200)", async () => {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Hitpay-Signature": correctSignature },
        body: bodyString,
      });
      assert.equal(res.status, 200);
    });

    await t.test("tampered signature is rejected (401)", async () => {
      const tamperedSignature = `${correctSignature.slice(0, -4)}0000`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Hitpay-Signature": tamperedSignature },
        body: bodyString,
      });
      assert.equal(res.status, 401);
    });

    await t.test("missing signature header is rejected (401)", async () => {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: bodyString,
      });
      assert.equal(res.status, 401);
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
