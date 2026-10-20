/**
 * HitPay payment-request client: fee calculation + payment-request creation.
 *
 * Deliberately split into two halves:
 *   1. `calculateHitPayFeeCents` — pure arithmetic, no I/O, trivially
 *      unit-testable. Reads its formula from `HITPAY_FEE_TABLE`
 *      (hitpayConstants.ts, Task 1) so the rates live in exactly one place.
 *   2. `createHitPayPaymentRequest` — the real HTTP call to HitPay's
 *      `POST /v1/payment-requests` API. Not exercised by unit tests here
 *      (would require live/sandbox HitPay credentials); verified by
 *      inspection against HitPay's documented request/response shape.
 *
 * ---------------------------------------------------------------------------
 * RESOLVED: amount unit convention (major units, NOT cents)
 * ---------------------------------------------------------------------------
 * HitPay's online-payments guide (https://docs.hitpayapp.com/apis/guide/online-payments)
 * shows the `amount` field as a MAJOR-unit decimal string, not minor units:
 *   - NodeJS sample: `amount: '599'` (SGD 5.99) sent via
 *     `new URLSearchParams({...})` as form-encoded.
 *   - PHP sample: `'amount' => '599'` — same value, same convention.
 *   - The parameter table's own example value is `"2500.00"`.
 *   - The sample response for a created payment request echoes the amount
 *     back as `"amount": "599.00"` — confirming HitPay normalizes/returns a
 *     two-decimal-place MAJOR-unit string, not centavos/cents.
 * Source fetched live on 2026-10-20. Confidence: high (primary-source docs,
 * three independent example points all agree: request amount, parameter
 * table example, and echoed response amount are all consistently in major
 * units with up to 2 decimal places).
 *
 * CONCLUSION: this codebase's `amountCents` (always integer centavos) must
 * be divided by 100 and formatted as a fixed 2-decimal-place string before
 * being sent to HitPay. `centsToHitPayAmountString` below does this
 * conversion in one place so it can't be duplicated/drift.
 * ---------------------------------------------------------------------------
 */

import { env } from "../../config/env.js";
import { HITPAY_FEE_TABLE, HITPAY_PAYMENT_METHODS, type HitPayMethodKey } from "./hitpayConstants.js";

/**
 * Computes the HitPay processing fee, in centavos, for a given payment
 * method and base amount (also in centavos).
 *
 * Per `HITPAY_FEE_TABLE`:
 *   - `minimumFlat: true` (qrph, instapay): fee = max(percent * base, flatCents)
 *     ("whichever is higher").
 *   - `minimumFlat: false` (card, gcash): fee = percent * base + flatCents
 *     (a flat add-on, or zero add-on for gcash's pure-percentage rate).
 *
 * Pure function: no I/O, no env access. Rounds to the nearest centavo.
 */
export function calculateHitPayFeeCents(method: HitPayMethodKey, baseAmountCents: number): number {
  const { percent, flatCents, minimumFlat } = HITPAY_FEE_TABLE[method];
  const percentFeeCents = percent * baseAmountCents;

  const feeCents = minimumFlat ? Math.max(percentFeeCents, flatCents) : percentFeeCents + flatCents;

  return Math.round(feeCents);
}

/**
 * Converts an integer centavo amount to the decimal major-unit string
 * HitPay's API expects (e.g. 10000 -> "100.00"). See the module-level
 * comment above for the research backing this conversion.
 */
function centsToHitPayAmountString(amountCents: number): string {
  return (amountCents / 100).toFixed(2);
}

export interface CreateHitPayPaymentRequestInput {
  method: HitPayMethodKey;
  amountCents: number;
  referenceNumber: string;
  redirectUrl: string;
}

export interface CreateHitPayPaymentRequestResult {
  paymentRequestId: string;
  checkoutUrl: string;
}

function hitPayApiBaseUrl(): string {
  return env.NODE_ENV === "production" ? "https://api.hit-pay.com" : "https://api.sandbox.hit-pay.com";
}

/**
 * Calls HitPay's `POST /v1/payment-requests` to create a hosted checkout
 * payment request for the given method/amount, returning HitPay's own
 * payment-request id and hosted checkout URL.
 *
 * Real I/O — not covered by unit tests in this module (would require live
 * HitPay sandbox credentials). The request shape below is verified by
 * inspection against HitPay's documented example request/response (see
 * module-level comment for the amount-unit research).
 *
 * SECURITY: never include `env.HITPAY_API_KEY` in any thrown error message
 * or log line — only HTTP status codes and HitPay's own (non-secret)
 * response fields are surfaced on failure.
 */
export async function createHitPayPaymentRequest(
  input: CreateHitPayPaymentRequestInput,
): Promise<CreateHitPayPaymentRequestResult> {
  const methodCode = HITPAY_PAYMENT_METHODS[input.method];

  const body = new URLSearchParams({
    amount: centsToHitPayAmountString(input.amountCents),
    currency: "PHP",
    "payment_methods[]": methodCode,
    reference_number: input.referenceNumber,
    redirect_url: input.redirectUrl,
  });

  const response = await fetch(`${hitPayApiBaseUrl()}/v1/payment-requests`, {
    method: "POST",
    headers: {
      "X-BUSINESS-API-KEY": env.HITPAY_API_KEY,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });

  if (!response.ok) {
    // Never include the response body here: HitPay error payloads could
    // conceivably echo back request details, and we must not risk leaking
    // anything sensitive (and must never log/echo the API key regardless).
    throw new Error(`HitPay payment-request creation failed with status ${response.status}`);
  }

  const data = (await response.json()) as { id?: unknown; url?: unknown };

  if (typeof data.id !== "string" || typeof data.url !== "string") {
    throw new Error("HitPay payment-request creation returned an unexpected response shape");
  }

  return {
    paymentRequestId: data.id,
    checkoutUrl: data.url,
  };
}
