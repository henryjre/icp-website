# HitPay Payment Gateway Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the manual bank/QRPh/GCash payment-confirmation system with HitPay-hosted checkout for four methods (Cards, GCash, QRPh, InstaPay), with automatic webhook-driven invoice confirmation and a hidden manual-override safety valve.

**Architecture:** A new `apps/server/src/modules/billing/hitpay.ts` module owns HitPay API calls (create payment request) and fee calculation. A new `PaymentRequestSnapshot` Prisma model records exactly which invoices a given HitPay payment request covers, created at request time and consumed at webhook time — this is what makes webhook confirmation safe against the invoice-generation cron racing with payment completion (see the design spec's Constraints section). A new public route creates payment requests and redirects; a new public webhook route verifies HMAC-SHA256 signatures over the raw request body and marks exactly the snapshotted invoices paid. The public billing Pay page is rewritten to drive this flow instead of showing static bank-transfer instructions. The admin Payment Methods page and the day-to-day Mark-as-Paid button are removed from their current locations; a confirm-gated manual override is added to the admin Invoices page as a recovery path.

**Tech Stack:** Same as the rest of this codebase — Express 4, Prisma 6 + PostgreSQL, Zod, `express-rate-limit`, React + Vite + Tailwind for the two frontends. New: Node's built-in `crypto` module for HMAC-SHA256 (no new dependency needed — `createHmac`/`timingSafeEqual` are standard library).

**Spec:** `docs/superpowers/specs/2026-10-20-hitpay-integration-design.md`

## Global Constraints

- Invoice amounts (`Invoice.amountCents`) are never inflated by the HitPay fee — the fee exists only in the HitPay payment-request `amount` and in what's shown to the client before redirect.
- HitPay rate table (hardcoded, Philippines, rates exclude VAT per HitPay's own pricing page — confirm whether VAT needs to be added on top before finalizing the constant, per Task 1's own verification step):
  - Cards (domestic, online): 3% + ₱15
  - GCash (online): 2.3%
  - QRPh: 1% or ₱20, whichever is higher
  - InstaPay: 1.5% or ₱35, whichever is higher
- HitPay `payment_methods[]` enum values confirmed from HitPay's Philippines reference table: cards = `card_cybersource`, GCash = `gcash`, QRPh = `qrph_netbank` (note: HitPay's own table lists this entry as "QRPH / InstaPay" — there is a SEPARATE `upay_instapay` value also labeled "InstaPay"; Task 1 must resolve which one this integration actually uses for the "InstaPay" option before Task 2 hardcodes it, since guessing wrong misroutes a whole payment method).
- Webhook signature verification: HMAC-SHA256 over the **raw** JSON request body (not the parsed/re-serialized body — these are not guaranteed byte-identical), using the HitPay dashboard webhook salt as the HMAC key, hex digest, compared against the `Hitpay-Signature` request header using a constant-time comparison (Node's `crypto.timingSafeEqual`, never `===`). A signature mismatch or missing header must reject the request (401/400) and must NOT process the payload.
- The webhook handler marks paid exactly the invoice IDs recorded in the `PaymentRequestSnapshot` for that payment's `reference_number` — never a live re-query of "currently unpaid invoices" — because the invoice-generation cron (`cron.ts`, hourly tick on the 1st of the month) can create a new unpaid invoice in the window between payment-request creation and webhook delivery.
- The webhook handler is idempotent per HitPay payment reference: if a payment's webhook has already been successfully processed, redelivery is a safe no-op (checked before any mutation, not just before sending notifications).
- HitPay credentials (`HITPAY_API_KEY`, `HITPAY_WEBHOOK_SALT`) are environment variables added to the existing Zod `envSchema` in `apps/server/src/config/env.ts`, following that file's existing pattern exactly (same style as `DO_API_TOKEN`, `SUPERADMIN_JWT_SECRET`, etc.) — never hardcoded, never logged.
- No new job queue or retry infrastructure is introduced — this codebase has none (confirmed: `cron.ts` is a bare `setInterval`), and the design spec explicitly scopes that out. The webhook handler must be safely re-runnable end-to-end on its own (idempotency per the point above), not rely on anything retrying it.

## Review Focus

- **Raw body availability for HMAC verification**: `apps/server/src/app.ts` applies `express.json()` globally before any route is reached, which by default discards the raw request bytes — a webhook handler computing HMAC over `JSON.stringify(req.body)` would verify against re-serialized JSON, which is not guaranteed byte-identical to what HitPay actually sent and signed. The task that adds the webhook route must capture true raw bytes (e.g. via `express.json({ verify: (req, res, buf) => { req.rawBody = buf; } })`) and its own test must prove this, not just that the handler recognizes a correct signature over the parsed-and-reserialized body.
- **Two overlapping unpaid invoices generated mid-flow**: a client starts a HitPay payment with balance X, then the monthly invoice cron fires before the webhook arrives, adding a new unpaid invoice — the webhook must still only mark the originally-snapshotted invoices paid, leaving the new invoice correctly unpaid. This is the specific race the snapshot model exists to prevent; the task implementing the webhook handler must have a test that actually constructs this race (create a snapshot, then create an additional unpaid invoice, then process the webhook) and asserts the new invoice is untouched.
- **Rate-limit abuse on payment-request creation**: the new public (unauthenticated) endpoint that creates a HitPay payment request must not let someone spam HitPay payment-request creation (each one is a real API call, possibly rate-limited or costed by HitPay itself) — needs its own `express-rate-limit` instance, not shared with an unrelated route's budget.
- **Webhook amount mismatch silently trusted**: if the HitPay-confirmed payment amount (minus the known fee) doesn't match the snapshot's recorded invoice total, the handler must not guess and mark invoices paid anyway — it must log the discrepancy and leave invoices untouched for manual review, per the design spec. A task must have a test for this mismatch path, not just the happy path.
- **Manual override discoverability vs. safety**: the recovery-path "mark as paid" override must be genuinely hard to trigger by accident (behind its own confirm step, not just relocated) while still being findable by an admin who actually needs it during an incident — this is a UX tradeoff worth a deliberate look, not just "move the button."

---

## File Structure

**Server (`apps/server/src/modules/billing/`):**
- `hitpayClient.ts` — HTTP calls to HitPay's API (create payment request), fee calculation table + function, HMAC signature verification helper.
- `hitpayClient.test.ts` — fee calculation tests (all four methods, "whichever is higher" rules), signature verification tests (valid, tampered, missing header).
- `routes.ts` — extended with: `POST /pay/create` (public, creates a snapshot + HitPay payment request, returns the redirect URL), `POST /webhooks/hitpay` (public, verifies signature, processes payment confirmation), and removal of the existing `/admin/payment-methods*` routes (Task 6).
- `invoiceGeneration.ts` — unchanged logic, but a new helper `getUnpaidInvoicesSnapshot()` exported for Task 2 to use when building a `PaymentRequestSnapshot`.

**Prisma schema (`apps/server/prisma/schema.prisma`):** new `PaymentRequestSnapshot` model (Task 1).

**Billing frontend (`apps/billing/`):**
- `src/app/pages/Pay.tsx` — rewritten: method selection (4 HitPay methods) → fee preview → redirect, replacing the existing manual bank-transfer instructions flow.
- `src/app/pages/PaymentMethods.tsx` and its route — removed (Task 7).
- `src/app/lib/api.ts` — extended with `createHitPayPaymentRequest(method)`.

**Admin frontend (`apps/admin/`):**
- `src/app/pages/PaymentMethods.tsx` and its route/nav entry — removed (Task 6).
- `src/app/pages/Invoices.tsx` — the day-to-day "Mark as Paid" button removed; a new confirm-gated "Reconcile manually" action added per invoice (Task 8).
- `src/app/lib/api.ts` — `createPaymentMethod`/`updatePaymentMethod`/`deletePaymentMethod`/`requestPaymentMethodUploadUrl`/`fetchPaymentMethods` removed; a new `reconcileInvoiceManually(token, id)` added.

---

### Task 1: Verify HitPay API contract details and finalize constants

**Files:**
- Create: `apps/server/src/modules/billing/hitpayConstants.ts`

**Interfaces:**
- Produces: `HITPAY_FEE_TABLE` (a typed record keyed by the four method identifiers, each with the fee formula needed for Task 2's calculation function), `HITPAY_PAYMENT_METHODS` (the four confirmed enum strings for the HitPay API).

This task is research-and-pin-down, not speculative coding — its job is to replace every "confirm this against HitPay's docs" note in the design spec with an actual verified value, so later tasks build on facts, not guesses.

- [ ] **Step 1: Resolve the QRPh vs. InstaPay enum ambiguity**

HitPay's Philippines payment-methods reference lists `qrph_netbank` under the display name "QRPH / InstaPay", and separately lists `upay_instapay` labeled "InstaPay". Determine which one this integration's "InstaPay" option should use — check HitPay's dashboard (if sandbox/account access is available), their support docs, or contact HitPay support directly if genuinely ambiguous from documentation alone. Record the resolution and its source as a comment in `hitpayConstants.ts` next to the chosen value. If this cannot be resolved with confidence, flag it clearly in your task report rather than guessing — this determines which real payment rail a customer's "InstaPay" selection routes through.

- [ ] **Step 2: Confirm whether the fee percentages need VAT added**

HitPay's pricing page states rates "exclude VAT". Determine whether HitPay deducts VAT on top of the listed rate from the merchant's payout (meaning our fee calculation, which exists only to determine what to charge the CLIENT, might need to account for VAT to make the business whole), or whether VAT is a merchant-side tax matter that doesn't affect what the client should be charged. This may require checking HitPay's dashboard fee breakdown on a real transaction, or asking HitPay support. Record the decision and reasoning in a comment in `hitpayConstants.ts`.

- [ ] **Step 3: Confirm sandbox credential availability**

Determine whether sandbox/test HitPay credentials are available for development (HitPay's docs reference `api.sandbox.hit-pay.com` as a distinct environment). If the business owner has not yet signed up for a HitPay account, this blocks real end-to-end testing of Tasks 2-5 — report this clearly rather than silently testing only against mocks. If sandbox credentials exist, note how to obtain them (dashboard section) for later tasks' manual verification steps.

- [ ] **Step 4: Write `hitpayConstants.ts`**

```ts
export const HITPAY_PAYMENT_METHODS = {
  card: "card_cybersource",
  gcash: "gcash",
  qrph: "qrph_netbank",
  instapay: "qrph_netbank" /* or "upay_instapay" — see Step 1 resolution */,
} as const;

export type HitPayMethodKey = keyof typeof HITPAY_PAYMENT_METHODS;

export const HITPAY_FEE_TABLE: Record<HitPayMethodKey, { percent: number; flatCents: number; minimumFlat: boolean }> = {
  card: { percent: 0.03, flatCents: 1500, minimumFlat: false }, // 3% + ₱15
  gcash: { percent: 0.023, flatCents: 0, minimumFlat: false }, // 2.3%, no flat component
  qrph: { percent: 0.01, flatCents: 2000, minimumFlat: true }, // 1% or ₱20, whichever is higher
  instapay: { percent: 0.015, flatCents: 3500, minimumFlat: true }, // 1.5% or ₱35, whichever is higher
};
```

Adjust the exact shape as needed once Steps 1-2 are resolved — the brief above is a starting point, not a mandate on exact field names, but the four methods and their rates must be correct per the verified source.

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/modules/billing/hitpayConstants.ts
git commit -m "docs(server): pin down verified HitPay API constants"
```

---

### Task 2: Prisma schema — PaymentRequestSnapshot model

**Files:**
- Modify: `apps/server/prisma/schema.prisma`
- Create: a new Prisma migration

**Interfaces:**
- Produces: `PaymentRequestSnapshot { id, hitpayReferenceNumber (unique), invoiceIds (String[] or a join — builder's call based on Prisma/Postgres array support conventions already used elsewhere in this schema, if any), totalAmountCents, feeCents, method, status (enum: Pending/Completed/Failed), createdAt, completedAt }`.

- [ ] **Step 1: Add the model to `schema.prisma`**

Follow the existing schema's conventions exactly: `@id @default(cuid())`, PascalCase model name, camelCase fields. Add a `PaymentRequestStatus` enum (`Pending`, `Completed`, `Failed`) following the existing `InvoiceStatus`/`PaymentMethodType` enum style. `hitpayReferenceNumber` needs a `@unique` constraint — this is the lookup key the webhook handler uses, and it also provides a natural idempotency guard (attempting to create two snapshots with the same reference is impossible by construction, though in practice each payment attempt should generate its own unique reference).

Decide how to store the set of covered invoice IDs: a native Postgres string array column (`String[]`, Prisma supports this for Postgres) is likely simplest given there's no existing join-table precedent in this schema to match — but check whether this schema's Postgres provider config supports array columns cleanly before committing to that shape, and use a join table instead if there's a reason to prefer it.

- [ ] **Step 2: Generate and apply the migration**

Run: `pnpm --filter @icp/server exec tsx src/scripts/prisma.ts migrate dev --name add_payment_request_snapshot` (the plain `prisma:migrate` script's `--name` flag forwarding is broken through pnpm, per a prior task's finding in this codebase — use the `tsx` invocation directly).
Expected: migration applies cleanly to the local dev DB.

- [ ] **Step 3: Run the zero-downtime migration check**

Run: `pnpm run test:migrations`
Expected: PASS (purely additive — new enum, new table).

- [ ] **Step 4: Commit**

```bash
git add apps/server/prisma/schema.prisma apps/server/prisma/migrations
git commit -m "feat(server): add PaymentRequestSnapshot model for HitPay payment tracking"
```

---

### Task 3: Fee calculation + HitPay payment-request creation client

**Files:**
- Create: `apps/server/src/modules/billing/hitpayClient.ts`
- Test: `apps/server/src/modules/billing/hitpayClient.test.ts`
- Modify: `apps/server/src/config/env.ts` (add `HITPAY_API_KEY`, `HITPAY_WEBHOOK_SALT`)

**Interfaces:**
- Consumes: `HITPAY_FEE_TABLE`, `HITPAY_PAYMENT_METHODS` from Task 1's `hitpayConstants.ts`; `env` from `config/env.js`.
- Produces: `calculateHitPayFeeCents(method: HitPayMethodKey, baseAmountCents: number): number` (pure function, no I/O); `createHitPayPaymentRequest(input: { method: HitPayMethodKey, amountCents: number, referenceNumber: string, redirectUrl: string }): Promise<{ paymentRequestId: string, checkoutUrl: string }>` (calls HitPay's `POST /v1/payment-requests`).

- [ ] **Step 1: Add `HITPAY_API_KEY` and `HITPAY_WEBHOOK_SALT` to the env schema**

In `apps/server/src/config/env.ts`, following the exact existing pattern (e.g. `z.string().min(1)`, grouped with a comment like the existing `DO_API_TOKEN` block explaining what they're for).

- [ ] **Step 2: Write the failing tests for fee calculation**

```ts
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
```

(Adjust the exact numbers to match whatever Task 1 Step 2 resolved for VAT handling, if VAT changes the formula.)

- [ ] **Step 3: Run tests to verify they fail**

Run: `pnpm --filter @icp/server run test`
Expected: FAIL — module not found.

- [ ] **Step 4: Implement `calculateHitPayFeeCents`**

Pure arithmetic from `HITPAY_FEE_TABLE`: `percent * baseAmountCents`, compared against `flatCents` when `minimumFlat` is true (take the max), or just the percent amount when `minimumFlat` is false (card, gcash have no "whichever is higher" rule per the verified rates — confirm this against Task 1's findings; the design brief's rate table shows card/gcash as pure-percentage-plus-flat or pure-percentage, not "higher of," so the comparison logic only applies to qrph/instapay).

- [ ] **Step 5: Run tests to verify they pass**

Run: same as Step 3.
Expected: PASS.

- [ ] **Step 6: Implement `createHitPayPaymentRequest`**

`POST` to `${env.NODE_ENV === "production" ? "https://api.hit-pay.com" : "https://api.sandbox.hit-pay.com"}/v1/payment-requests` with header `X-BUSINESS-API-KEY: env.HITPAY_API_KEY`, `Content-Type: application/x-www-form-urlencoded`, body form-encoded with `amount` (in HitPay's expected unit — confirm from the docs whether HitPay expects major units like "100.00" or minor units like cents; the design research found `amount` as a required field but did not confirm the unit — verify this before shipping, since a unit mismatch would charge 100x too much or too little), `currency=PHP`, `payment_methods[]=<the one method>`, `reference_number`, `redirect_url`. Parse the response for `id` (store as `paymentRequestId`) and `url` (the hosted checkout URL, per Task 1's research — confirm this field name against a real API response if sandbox access exists). Throw a clear error on a non-2xx response; never log the API key.

- [ ] **Step 7: Commit**

```bash
git add apps/server/src/modules/billing/hitpayClient.ts apps/server/src/modules/billing/hitpayClient.test.ts apps/server/src/config/env.ts
git commit -m "feat(server): add HitPay fee calculation and payment-request client"
```

---

### Task 4: Webhook signature verification + raw-body capture

**Files:**
- Modify: `apps/server/src/app.ts` (raw-body capture for the webhook path)
- Create: `apps/server/src/modules/billing/hitpayWebhookAuth.ts`
- Test: `apps/server/src/modules/billing/hitpayWebhookAuth.test.ts`

**Interfaces:**
- Produces: `verifyHitPaySignature(rawBody: Buffer, signatureHeader: string | undefined): boolean` (pure function given raw bytes and the header value — returns false on any mismatch, missing header, or malformed input; never throws for a bad signature, only for a genuine programming error).

- [ ] **Step 1: Capture raw body bytes in `app.ts`**

`express.json()` as currently configured (`app.use(express.json({ limit: "10mb" }))`) discards raw bytes by default. Add a `verify` option that stashes the raw buffer onto the request object, e.g.:

```ts
app.use(express.json({
  limit: "10mb",
  verify: (req, _res, buf) => {
    (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
  },
}));
```

Extend the Express request type declaration (check `apps/server/src/types/express.d.ts`, already extended for `req.user`/`req.superadmin` by earlier work in this codebase — follow that exact pattern) to add `rawBody?: Buffer`.

- [ ] **Step 2: Write the failing tests**

```ts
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
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `pnpm --filter @icp/server run test`
Expected: FAIL — module not found.

- [ ] **Step 4: Implement `verifyHitPaySignature`**

`createHmac("sha256", salt).update(rawBody).digest("hex")`, then compare against the provided header using `crypto.timingSafeEqual` on two equal-length buffers (guard: if lengths differ, return false immediately rather than letting `timingSafeEqual` throw — a length mismatch is itself a sign of tampering/malformed input, not a programming error).

- [ ] **Step 5: Run tests to verify they pass**

Run: same as Step 3.
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/server/src/app.ts apps/server/src/types/express.d.ts apps/server/src/modules/billing/hitpayWebhookAuth.ts apps/server/src/modules/billing/hitpayWebhookAuth.test.ts
git commit -m "feat(server): add raw-body capture and HitPay webhook signature verification"
```

---

### Task 5: Payment-request creation route + webhook handler route

**Files:**
- Modify: `apps/server/src/modules/billing/routes.ts`
- Modify: `apps/server/src/modules/billing/schemas.ts` (new Zod schemas for the request bodies)
- Modify: `apps/server/src/modules/billing/invoiceGeneration.ts` (add `getUnpaidInvoicesSnapshot()`)
- Test: a new `apps/server/src/modules/billing/hitpayWebhookHandler.test.ts` if the webhook-processing logic is extracted into its own testable function (recommended — see Step 5)

**Interfaces:**
- Consumes: `calculateHitPayFeeCents`, `createHitPayPaymentRequest` (Task 3), `verifyHitPaySignature` (Task 4), `HITPAY_PAYMENT_METHODS` (Task 1).
- Produces: `POST /api/billing/pay/create` (public, body `{ method: HitPayMethodKey }`, returns `{ checkoutUrl: string }`); `POST /api/billing/webhooks/hitpay` (public, no superadminGuard — authenticated by HMAC signature instead).

- [ ] **Step 1: Add `getUnpaidInvoicesSnapshot()` to `invoiceGeneration.ts`**

```ts
export async function getUnpaidInvoicesSnapshot(): Promise<{ invoiceIds: string[]; totalCents: number }> {
  const unpaid = await prisma.invoice.findMany({ where: { status: "Unpaid" }, select: { id: true, amountCents: true } });
  return {
    invoiceIds: unpaid.map((i) => i.id),
    totalCents: unpaid.reduce((sum, i) => sum + i.amountCents, 0),
  };
}
```

- [ ] **Step 2: Add Zod schemas for the new routes**

`createPaymentRequestBodySchema`: `{ method: z.enum(["card", "gcash", "qrph", "instapay"]) }`. The webhook route's body is not validated via the existing `validate` middleware pattern (it needs raw-body HMAC verification BEFORE any JSON-shape validation makes sense) — handle its payload shape checking inline in the route handler after signature verification passes.

- [ ] **Step 3: Implement `POST /pay/create`**

Rate-limited with its own `express-rate-limit` instance (do not share the existing `doStatsLimiter`'s budget — this creates real HitPay API calls, a lower limit like 10/min/IP is reasonable). Handler: call `getUnpaidInvoicesSnapshot()`; if `invoiceIds` is empty, return an error (nothing to pay). Generate a unique `referenceNumber` (e.g. a cuid or similar — check what ID generation this codebase already uses, likely via Prisma's `cuid()`, and use something consistent). Calculate the fee via `calculateHitPayFeeCents(method, totalCents)`. Create a `PaymentRequestSnapshot` row (`status: "Pending"`) BEFORE calling HitPay (so if the HitPay call fails, there's no dangling payment-less snapshot assumption — actually: create the snapshot, call HitPay, and if HitPay's call fails, mark the snapshot `Failed` or delete it — builder's call on exact failure-cleanup semantics, but the snapshot must never be left `Pending` forever with no corresponding real HitPay payment request). Call `createHitPayPaymentRequest` with `amountCents: totalCents + feeCents`, the one selected method, the reference number, and `redirectUrl: ${env.VITE_PUBLIC_SITE_URL or equivalent billing-app base URL}/pay?payment_request_id={id}` — HitPay appends its own status query params on top per Task 1's research (confirm the exact param names from HitPay's docs or a real response). Keep this URL construction simple (just the Pay page's own URL); Task 7 Step 4 is responsible for reading whatever query params land there and deciding what to show — this task does not need to anticipate that shape, only point the redirect at the right page.

- [ ] **Step 4: Implement `POST /webhooks/hitpay`**

Read `req.rawBody` (Task 4) and the `Hitpay-Signature` header. Call `verifyHitPaySignature`; on failure, respond 401 immediately and do nothing else (no logging of payload contents that could leak sensitive data, though logging that a verification failure occurred is fine and useful). On success, parse `req.body` (already JSON-parsed by the existing middleware) for `status` and `reference_number`. If `status !== "completed"`, acknowledge (200) and do nothing (HitPay sends webhooks for other states too, per Task 1's research — this handler only acts on `completed`).

Look up the `PaymentRequestSnapshot` by `hitpayReferenceNumber === reference_number`. If none found, log a warning (an unrecognized reference is unusual but not necessarily an attack — could be a stale/retried webhook for a since-deleted test, or misconfiguration) and return 200 (acknowledge receipt so HitPay doesn't retry indefinitely for something we can't resolve) without mutating anything.

If found and `status === "Completed"` already (idempotency check — do this BEFORE any other mutation), return 200 immediately, no further action.

Verify the confirmed payment amount (from the webhook payload's `payments` array, per Task 1's research into the payload shape) minus the known fee equals the snapshot's `totalAmountCents`. On mismatch, log the discrepancy clearly (include the snapshot ID, expected vs. actual amounts) and leave the snapshot `Pending`/invoices untouched — do NOT mark anything paid. Return 200 (acknowledged, but flagged for manual review via the audit log — see below) rather than an error status, since erroring might cause HitPay to retry a payload that will never resolve differently.

On successful verification: in a single transaction, mark the snapshot `Completed` with `completedAt`, mark every invoice ID in the snapshot's `invoiceIds` as `Paid` with `paidAt: new Date()`, and write one `BillingAuditLogEntry` with `action: "invoice.paid_via_hitpay"` and `details` summarizing the amount and covered invoices. Even on an amount mismatch (the paragraph above), write a `BillingAuditLogEntry` with a distinct action (e.g. `"hitpay.payment_amount_mismatch"`) so there's a visible trail for the admin to investigate — this is a real finding that must not be silent.

- [ ] **Step 5: Extract the webhook-processing logic into a testable function**

To make the race-condition test in the Review Focus section practical, factor the core logic of Step 4 (everything after signature verification) into an exported function, e.g. `processHitPayWebhookPayload(payload: unknown): Promise<{ outcome: "paid" | "already_processed" | "unknown_reference" | "amount_mismatch" }>`, called by the route handler. Write `hitpayWebhookHandler.test.ts` against this function directly (bypassing HTTP/signature concerns, which Task 4 already tested in isolation) with:
  - A happy-path test: create a snapshot, call the function with a matching completed payload, assert the snapshotted invoices are now Paid.
  - **The race-condition test** (Review Focus): create a snapshot covering invoices A and B, then create a NEW unpaid invoice C (simulating the cron firing mid-flow), then process the webhook — assert A and B are Paid, and C is still Unpaid.
  - An idempotency test: process the same completed payload twice, assert the second call is a no-op (`outcome: "already_processed"`) and doesn't throw or double-write the audit log.
  - An amount-mismatch test: a payload whose confirmed amount doesn't match the snapshot — assert no invoices are marked paid and the mismatch is logged.

- [ ] **Step 6: Run the full test suite**

Run: `pnpm --filter @icp/server run test`
Expected: all new and existing tests pass.

- [ ] **Step 7: Mount both routes and verify `app.ts`'s raw-body capture actually applies to them**

Confirm `POST /api/billing/webhooks/hitpay` is reached through the same `express.json()` middleware instance that Task 4 modified (it should be, since that middleware is global in `app.ts`) — if for any reason the webhook route needs to be mounted before the global JSON parser (uncommon, but double-check), adjust accordingly so `req.rawBody` is actually populated at the route handler.

- [ ] **Step 8: Commit**

```bash
git add apps/server/src/modules/billing/routes.ts apps/server/src/modules/billing/schemas.ts apps/server/src/modules/billing/invoiceGeneration.ts apps/server/src/modules/billing/hitpayWebhookHandler.test.ts
git commit -m "feat(server): add HitPay payment-request creation and webhook confirmation routes"
```

---

### Task 6: Remove manual payment methods (admin + public)

**Files:**
- Modify: `apps/server/src/modules/billing/routes.ts` (remove `/admin/payment-methods*` routes)
- Modify: `apps/admin/src/main.tsx`, `apps/admin/src/app/components/Sidebar.tsx` (remove Payment Methods nav entry/route)
- Delete: `apps/admin/src/app/pages/PaymentMethods.tsx`
- Modify: `apps/billing/src/main.tsx`, `apps/billing/src/app/components/Sidebar.tsx` (remove Payment Methods nav entry/route)
- Delete: `apps/billing/src/app/pages/PaymentMethods.tsx`

**Interfaces:**
- Removes: `POST/GET/PATCH/DELETE /api/billing/admin/payment-methods*`, `POST /api/billing/admin/payment-methods/upload-url`. The `PaymentMethod` Prisma model and its table are left in place, unused (per the design spec's builder note — lower risk than a destructive migration; no task deletes the model from the schema).

- [ ] **Step 1: Remove the payment-methods routes from `routes.ts`**

Delete the route handlers; leave the `PaymentMethod`-related Zod schemas in `schemas.ts` alone (dead code, harmless) unless they cause lint/unused-import errors, in which case remove just the unused exports.

- [ ] **Step 2: Remove the admin PaymentMethods page and its route**

Delete `apps/admin/src/app/pages/PaymentMethods.tsx`. Remove its route from `main.tsx` and its nav entry from `Sidebar.tsx`.

- [ ] **Step 3: Remove the public billing PaymentMethods page and its route**

Delete `apps/billing/src/app/pages/PaymentMethods.tsx`. Remove its route from `main.tsx` and its nav entry from `Sidebar.tsx`. Check `Overview.tsx`'s "Ways to pay" compact strip (added in an earlier task) and its "View details →" link to `/payment-methods` — this link now points nowhere; remove that strip/section entirely, since manual payment methods no longer exist to preview.

- [ ] **Step 4: Typecheck both frontends and the server**

Run: `pnpm --filter @icp/admin exec tsc --noEmit`, `pnpm --filter @icp/billing exec tsc --noEmit`, `pnpm --filter @icp/server exec tsc --noEmit`
Expected: no errors (confirms no other file still imports the deleted pages/routes).

- [ ] **Step 5: Commit**

```bash
git add -A apps/server/src/modules/billing/routes.ts apps/admin/src/main.tsx apps/admin/src/app/components/Sidebar.tsx apps/billing/src/main.tsx apps/billing/src/app/components/Sidebar.tsx apps/billing/src/app/pages/Overview.tsx
git commit -m "feat: remove manual payment methods pages and routes"
```

---

### Task 7: Rewrite the public Pay page for HitPay checkout

**Files:**
- Modify: `apps/billing/src/app/pages/Pay.tsx`
- Modify: `apps/billing/src/app/lib/api.ts` (add `createHitPayPaymentRequest`)

**Interfaces:**
- Consumes: `POST /api/billing/pay/create` (Task 5).
- Produces: a rewritten Pay page UI.

- [ ] **Step 1: Add the API call to `api.ts`**

`createHitPayPaymentRequest(method: "card" | "gcash" | "qrph" | "instapay"): Promise<{ checkoutUrl: string }>` — plain `fetch`, same pattern as this file's other calls (no auth needed, matches the public billing app's convention).

- [ ] **Step 2: Rewrite `Pay.tsx`'s method-selection step**

Keep the existing visual pattern (method cards, selection state) from the current implementation, but swap the four options to Cards / GCash / QRPh / InstaPay (icons can be reused/adapted from the existing Bank/QRPh/GCash icon set already in this file). Remove the "Send the transfer" manual-instructions step and the "We'll confirm it" manual-confirmation notice entirely — replaced by Step 3 below.

- [ ] **Step 3: Add a fee preview + confirm-and-redirect step**

After a method is selected, show: the outstanding balance, the calculated fee for that method (the fee math needs to be available client-side for display — either duplicate the simple fee formula in the frontend using the same constants, imported or re-declared, since this is just arithmetic for display purposes and the server independently recalculates it authoritatively when creating the actual payment request; OR call the server once to get a quote before committing to redirect — builder's call, but the server-side calculation in Task 3 is always the authoritative one regardless of what the frontend shows), and the total the client will be charged on HitPay. A clear "Continue to payment" button that calls `createHitPayPaymentRequest` and redirects the browser to the returned `checkoutUrl` (`window.location.href = checkoutUrl`).

- [ ] **Step 4: Handle the redirect-back states**

Per the design spec's builder note: HitPay's `redirect_url` (set in Task 5's payment-request creation) carries payment status as query parameters when the client returns. Read these on the Pay page (or a dedicated route, builder's call) and show a clear "payment not completed, you can try again" state on failure/cancellation, versus a "payment received, your balance will update shortly" state on apparent success (the actual invoice-paid state is driven by the webhook, which may arrive slightly after the redirect — don't claim the invoice is paid here, just acknowledge the attempt).

- [ ] **Step 5: Manual verification**

Run: `pnpm --filter @icp/billing run dev` plus the backend running with real or sandbox HitPay credentials (per Task 1 Step 3's findings — if no sandbox access exists, this step is necessarily limited to UI-only verification without a real redirect/webhook round-trip, and that limitation should be noted in the task report).
Expected: method selection works, fee preview shows a sensible number, "Continue to payment" redirects to a real HitPay URL (or fails gracefully with a clear error if credentials aren't configured in this environment).

- [ ] **Step 6: Commit**

```bash
git add apps/billing/src/app/pages/Pay.tsx apps/billing/src/app/lib/api.ts
git commit -m "feat(billing): rewrite Pay page for HitPay-hosted checkout"
```

---

### Task 8: Admin — remove day-to-day Mark as Paid, add confirm-gated manual override

**Files:**
- Modify: `apps/admin/src/app/pages/Invoices.tsx`
- Modify: `apps/admin/src/app/lib/api.ts`
- Modify: `apps/server/src/modules/billing/routes.ts` (the existing `/admin/invoices/:id/mark-paid` route stays, but may need a copy/behavior adjustment — see Step 1)

**Interfaces:**
- Keeps: `POST /api/billing/admin/invoices/:id/mark-paid` (superadmin-guarded, unchanged route — this IS the manual override's backend, already built).
- Changes: only the admin frontend's presentation of this action.

- [ ] **Step 1: Confirm the existing mark-paid route's audit log action name is still appropriate**

The existing route writes `action: "invoice.marked_paid"` to the audit log. Per the design spec, this is correct and should stay distinguishable from the new `"invoice.paid_via_hitpay"` action (Task 5) — no route changes needed here, just confirm this hasn't drifted.

- [ ] **Step 2: Remove the day-to-day "Mark as Paid" button from the main invoice row UI**

In `apps/admin/src/app/pages/Invoices.tsx`, remove the per-row "Mark paid" button that currently sits inline with every unpaid invoice.

- [ ] **Step 3: Add a confirm-gated "Reconcile manually" action**

Per the design spec and Review Focus: this must be genuinely hard to trigger by accident. Add a per-invoice action (e.g. a small "…" menu or a secondary button distinct from the primary row actions, labeled something like "Payment not reflecting?") that opens a confirm dialog explaining this should only be used if HitPay has confirmed payment but the webhook didn't arrive — mirroring the existing SiteAccess page's confirm-dialog pattern in this same app (reuse that established pattern: a modal, explicit warning copy, a button that's disabled until some deliberate action, e.g. a checkbox or short delay — builder's call on the exact mechanism, but it must not be a single bare click). On confirm, call the existing mark-paid endpoint.

- [ ] **Step 4: Manual verification**

Run: `pnpm --filter @icp/admin run dev`, confirm no bare "Mark as Paid" button remains in the main list, confirm the reconcile action requires the deliberate extra step before it fires, confirm it still correctly marks the invoice paid and appears in the audit log as `invoice.marked_paid`.

- [ ] **Step 5: Commit**

```bash
git add apps/admin/src/app/pages/Invoices.tsx apps/admin/src/app/lib/api.ts
git commit -m "feat(admin): replace day-to-day mark-as-paid with confirm-gated manual override"
```

---

### Task 9: End-to-end verification pass

**Files:** none (verification only)

- [ ] **Step 1: Full local boot**

Run: `pnpm run dev` (starts server, web, billing, admin per the root script).

- [ ] **Step 2: Walk the fee-calculation and method-selection flow**

On the public billing Pay page, select each of the four methods in turn and confirm the displayed fee matches `calculateHitPayFeeCents`'s values for the current outstanding balance (spot-check the arithmetic by hand for at least one method).

- [ ] **Step 3: If sandbox HitPay credentials are available (per Task 1 Step 3), walk a real payment end-to-end**

Complete a real sandbox payment via the hosted checkout, confirm the redirect-back state renders sensibly, and confirm the webhook (may need a tool like a local tunnel for HitPay's sandbox to reach a local dev server, or test against a deployed environment — builder's call on practical mechanism) correctly marks the covered invoices paid and writes the `invoice.paid_via_hitpay` audit entry. If sandbox credentials are not available in this environment, this step is skipped and should be explicitly flagged as not-yet-verified in the final report, rather than silently passed over.

- [ ] **Step 4: Confirm manual payment methods are genuinely gone**

Navigate to where `/payment-methods` used to be on both apps — confirm no route exists (404 or redirect, not a broken page), confirm no nav links point to it anywhere.

- [ ] **Step 5: Confirm the admin manual override works and is appropriately gated**

Walk through marking an invoice paid via the new confirm-gated flow in admin; confirm it cannot be triggered by a single accidental click (same verification discipline as the original SiteAccess kill-switch task in this project's history — try to trigger it carelessly and confirm it resists).

- [ ] **Step 6: Run the full automated test suite one more time**

Run: `pnpm --filter @icp/server run test`, `pnpm --filter @icp/server exec tsc --noEmit`, `pnpm --filter @icp/billing exec tsc --noEmit`, `pnpm --filter @icp/admin exec tsc --noEmit`
Expected: all green.

- [ ] **Step 7: Request final review**

Use superpowers:requesting-code-review for a whole-branch review before merge, per that skill's process — this plan touches payment creation and webhook signature verification, both genuinely security/money-sensitive, so the final review should weight those areas heavily.
