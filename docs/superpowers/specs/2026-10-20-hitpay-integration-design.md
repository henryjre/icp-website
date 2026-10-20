# HitPay Payment Gateway Integration — Design

## Intent and why

The business owner has decided to adopt HitPay as the payment gateway for client billing, replacing the manual bank-transfer / QRPh / e-wallet confirmation system built earlier in this project. This is a direct reversal of an earlier explicit decision (no gateway, to avoid fees) — the owner has now decided the fee is acceptable *as long as the client shoulders it*, not the business. Manual admin confirmation ("mark as paid") is being deprecated as the primary workflow because HitPay can confirm payment automatically via webhook, removing the operational burden of checking bank apps.

## Goals

- The client picks one of four payment methods (Cards, GCash, QRPh, InstaPay) on our own Pay page, then is redirected to HitPay's hosted checkout to complete payment via that one method.
- The amount charged on HitPay equals the outstanding invoice balance **plus** a payment-processing fee calculated from HitPay's published per-method rate table, shown to the client as a distinct "Payment Fee" line before redirect — the client pays the fee, not the business.
- Invoice records continue to store the real, fee-free amount (`amountCents` is never inflated by the fee) — the fee exists only in the HitPay payment request and in what's shown to the client on the Pay page, never written back into `Invoice.amountCents`.
- On successful HitPay payment, a webhook automatically marks the covered invoice(s) `Paid` with no admin action required.
- The existing manual payment methods (admin-managed bank/QR/e-wallet entries, the public Payment Methods page, and admin's day-to-day "Mark as Paid" button) are removed from the primary flow.
- A hidden, confirm-gated manual override remains in admin for the specific recovery case of a missed or failed webhook — not a normal workflow, a safety valve.

## Non-goals

- Supporting any HitPay payment method beyond Cards, GCash, QRPh, and InstaPay in this phase.
- Partial payments, split payments across multiple methods, or paying only some of several outstanding invoices in one HitPay transaction (the existing "pay the full outstanding balance" model continues — HitPay just replaces how that single payment is collected and confirmed).
- Refund/chargeback handling beyond what's needed to keep invoice status correct if HitPay reports a refund (see Constraints — this phase does not build a refund UI, only notes where state could drift).
- Multi-currency. HitPay requests are PHP-only, matching the existing system.

## Anti-goals (would make this a failure even if "working")

- The HitPay webhook handler trusting an unsigned or incorrectly-verified request. A forged webhook call that marks an invoice paid without a real payment is a direct financial loss vector — signature verification is mandatory and must fail closed (reject, not silently accept, on any verification error).
- A fee calculated for the wrong method (e.g. client picks QRPh, but the payment request restricts to a different method, or the fee shown doesn't match what HitPay actually charges) — this is a trust-eroding bug on a client-facing payment amount.
- The manual "Mark as Paid" override being easy to trigger by accident, given it bypasses the one source of truth (the webhook) this phase establishes.
- Webhook processing that isn't idempotent — HitPay may redeliver a webhook; processing the same payment twice must not double-count or re-trigger side effects (e.g. a second "invoice paid" email).

## Constraints

- HitPay's rate table (from the business owner's screenshot, Philippines pricing) used for fee calculation:
  - Cards (domestic): 3% + ₱15; international cards: 4% + ₱15 (USD card transactions: 4.8%, per HitPay's own table — out of scope unless the business starts taking USD cards, which it doesn't)
  - GCash: 2.3%
  - QRPh: 1% or ₱20, whichever is higher
  - InstaPay: 1.5% or ₱35, whichever is higher
  - These are hardcoded in our codebase, not fetched from HitPay's API (HitPay does not expose a fee-quote endpoint) — they must be kept in sync by hand if HitPay changes pricing. One named constant table, easy to find and update.
- HitPay's `POST /v1/payment-requests` endpoint accepts a `payment_methods[]` array; passing a single-element array restricts the hosted checkout to that one method. Confirmed via HitPay's public API docs during design, not assumed.
- HitPay webhook signature verification: HitPay documents two distinct schemes — an HMAC-SHA256 over the raw JSON body compared against a `Hitpay-Signature` header (newer, dashboard-registered webhooks), and an older form-encoded scheme where an `hmac` field is computed by sorting and concatenating the other fields. **Which scheme applies to payment-request webhooks specifically must be confirmed directly against HitPay's current API docs and/or a sandbox test during implementation** — this design does not pin one down from memory, since the two docs pages describe different mechanisms and a wrong guess here is a security-relevant error.
- HitPay API credentials (API key, webhook salt) are environment variables, following this codebase's existing convention (same pattern as `DO_API_TOKEN`, `SMTP_*`, etc.) — never hardcoded, never logged.
- The existing `Invoice` model's `amountCents` field is the fee-free, authoritative amount. No schema change to that field's meaning.
- This system bills one client for one recurring monthly amount; a HitPay payment is expected to cover the full outstanding balance *as it stood when the payment request was created* (see the webhook confirmation section below for why "whatever's unpaid right now" is not safe to use at webhook time).
- **No webhook precedent exists in this codebase.** Confirmed by direct search: there is no prior gateway integration, no signature-verification helper, and no established idempotency pattern anywhere in `apps/server`. This HitPay webhook handler is the first of its kind here — it cannot lean on an existing in-repo convention and must establish its own, carefully, per the signature-verification and idempotency requirements above.
- **No durable job/retry infrastructure exists.** The only precedent for background/async work is the invoice-generation cron (`cron.ts`), which is a plain `setInterval` with no queue, no retry-on-failure, and no delivery guarantees — it relies entirely on the invoice-creation step being idempotent so an occasional double-fire is harmless. The webhook handler should be written with the same philosophy (make the handler itself safely re-runnable end-to-end, since nothing in this codebase will retry a failed webhook for you) rather than assuming any queue or retry layer will be added as part of this work — introducing one is explicitly out of scope unless the builder finds it genuinely necessary.

## Decisions made in conversation

**Integration point:** "Pay now" leads to a redesigned Pay page. Step 1 (method selection) now offers exactly Cards, GCash, QRPh, InstaPay — each mapped to its HitPay `payment_methods[]` enum value (exact enum strings to be confirmed against HitPay's current payment-methods reference during implementation; third-party sources disagree on some non-PH-relevant methods, so this must come from HitPay's own docs, not a search summary). Selecting a method computes and displays the fee for that method before the client proceeds, so they see the total HitPay will charge before being redirected.

**Payment creation:** On confirmation, the server creates a HitPay payment request for `amount = outstanding_balance_cents + fee_cents`, restricted to the selected method via `payment_methods: [<method>]`, PHP currency, with a reference/metadata value our webhook handler can use to identify this is our client's payment (exact mechanism — HitPay `reference_number` field or similar — to be confirmed against the API during implementation). The client is redirected to HitPay's hosted checkout URL returned by that call.

**Webhook confirmation — snapshot-based, not "whatever's unpaid now":** A naive handler that marks *every currently-unpaid invoice* as paid on webhook receipt has a real race: the monthly invoice cron (`cron.ts`) fires on an hourly tick throughout the 1st of the month, so a new invoice can be created in the window between the client being redirected to HitPay and the webhook arriving. If the handler trusts "whatever's unpaid right now" instead of what the payment actually covered, it can over-credit a payment onto an invoice the client never paid for. To close this:

- When the payment request is created, the server snapshots the exact set of invoice IDs (and their total) that make up the outstanding balance *at that moment* and stores that snapshot keyed to the HitPay payment request (new schema needed — left to the builder, but it must exist; a reference string alone is not enough to recover "which invoices" later).
- The webhook handler looks up that stored snapshot by the payment reference HitPay echoes back, not by recomputing "currently unpaid invoices" from scratch.
- It verifies the HitPay-confirmed payment amount (minus the known fee component) matches the snapshot's total before marking anything paid. On a mismatch, it does **not** guess — it logs the discrepancy (audit log + a loud error/alert path, exact mechanism left to the builder) and leaves the invoices as they are for manual review via the admin override, rather than silently marking a possibly-wrong set of invoices paid.
- It marks paid exactly the invoice IDs in that snapshot — never a live re-query of "unpaid invoices" — with `paidAt` set, and writes one `BillingAuditLogEntry` describing the HitPay-confirmed payment (distinct `action` value from the existing `invoice.marked_paid`, e.g. `invoice.paid_via_hitpay`, so the audit log can distinguish automatic gateway confirmation from the manual override).
- It is idempotent on the payment reference itself: if the same HitPay payment's webhook is redelivered (HitPay is known to retry), re-processing it is a safe no-op — check whether this reference was already successfully processed before taking any action, not just before sending the confirmation email.

This also covers the case of two independent successful payments landing against overlapping balances (e.g. a client double-clicks "Pay now" and completes both): each payment request has its own snapshot, so the second webhook's snapshot invoices would already be marked paid by the first — detected as "nothing left to mark" rather than double-processed. The resulting duplicate real-world payment is a business/support matter (a refund via HitPay's own dashboard), not something this system needs to resolve automatically.

**Fee transparency:** The fee is never written into `Invoice.amountCents`. It exists only as a computed, displayed value on the Pay page and as part of the `amount` sent to HitPay's payment-request API. The invoice history, statement PDF, and admin dashboard continue to reflect the real fee-free amounts throughout.

**Manual methods removal:** The public Payment Methods page, the admin Payment Methods management page (CRUD for bank/QR/e-wallet entries), and the day-to-day "Mark as Paid" button in the admin Invoices list are all removed from the primary UI. The underlying `PaymentMethod` model/table and its CRUD API routes may be deleted or left dormant — builder's call, see below.

**Manual override, kept as a safety valve:** A manual "mark as paid" action remains available in admin, but relocated out of the normal invoice-list flow into something that requires a deliberate extra step (e.g. an invoice detail view with a clearly-labeled "Payment not reflecting? Reconcile manually" action behind a confirm dialog) — framed in the UI as a recovery path for a missed/failed webhook, not a routine action. It still writes `invoice.marked_paid` to the audit log (the existing action name), so the audit trail can distinguish "the gateway confirmed this" from "an admin overrode this manually."

## What's left to the builder

- Exact HitPay API request/response shapes for `POST /v1/payment-requests` (field names, auth header format, sandbox vs. production base URL) — confirm directly against HitPay's current API reference at implementation time, not from this design doc's summary of search results.
- Exact webhook signature verification scheme (HMAC-over-JSON-body-with-header vs. form-field HMAC) and the exact header/field names — confirm against HitPay's docs and ideally a sandbox test before trusting any webhook in production. This is the single most security-sensitive unknown in this design and deserves direct verification, not inference.
- Exact `payment_methods[]` enum values for Cards, GCash, QRPh, and InstaPay — confirm against HitPay's payment-methods reference page directly (a general web search surfaced some inconsistency across HitPay's own documentation pages for methods not relevant here, like WeChat Pay — the four methods this phase needs should be double-checked individually).
- Whether HitPay sandbox credentials are available for development/testing before going live with real production credentials — if not, the builder should flag this rather than testing exclusively against production.
- Database/schema changes needed to track a HitPay payment request against our invoices (e.g. a new field or small table recording the HitPay payment request ID associated with a confirmation event, for idempotency and audit purposes) — not specified here, left as an implementation detail consistent with existing schema conventions.
- Whether to delete the `PaymentMethod` Prisma model and its CRUD routes outright, or leave them in place but unused/unlinked from the UI — a judgment call with low stakes either way; leaving them in place is lower-risk (no migration, reversible) and is the builder's default unless there's a reason to prefer deletion.
- The exact UI placement and copy for the manual-override "reconcile" action in admin.
- Rate-limiting and error handling for the new public (unauthenticated) Pay-page-triggered endpoint that creates a HitPay payment request — it should not be abusable to spam HitPay payment request creation.
- What the Pay page shows if the client is redirected back from HitPay after a failed/cancelled payment, versus a successful one (HitPay's redirect URLs typically carry a status) — not specified in this design, left to the builder to handle sensibly (e.g. a clear "payment was not completed" state with a way to retry).
