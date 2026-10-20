/**
 * HitPay API contract constants — Philippines payment methods and fees.
 *
 * This file exists to pin down values that were ambiguous or unverified in
 * the design spec, so Task 2+ build on confirmed facts instead of guesses.
 * Every value below is traceable to a cited source (see comments). Research
 * was performed via live WebSearch/WebFetch against HitPay's own docs and
 * pricing pages on 2026-10-20.
 *
 * ---------------------------------------------------------------------------
 * RESOLVED: QRPh vs. InstaPay enum ambiguity
 * ---------------------------------------------------------------------------
 * HitPay's official payment-methods reference
 * (https://docs.hitpayapp.com/apis/guide/payment-methods-reference) lists,
 * for the Philippines:
 *   - Display name "QRPH / InstaPay" -> method code `qrph_netbank`
 *   - Display name "InstaPay"        -> method code `upay_instapay` (grouped
 *     with Bayad Center / ECPay / Palawan Pawnshop under the "Over The
 *     Counter / Online Banking" method family)
 *
 * These are two DIFFERENT payment rails, not duplicate labels for the same
 * one:
 *   - `qrph_netbank` (dedicated docs page: https://docs.hitpayapp.com/payment-methods/qrph,
 *     page title just "QRPH") is strictly the BSP-standardized QR Ph
 *     QR-code-scan method. Its display name's "/ InstaPay" suffix refers to
 *     the fact that QR Ph transactions clear over the InstaPay interbank
 *     settlement rail under the hood — it is a clearing-mechanism footnote,
 *     not an indication that this code should be used for a customer-facing
 *     "InstaPay" option.
 *   - `upay_instapay` (docs page: https://docs.hitpayapp.com/payment-methods/overthecounter_bayad_ecpay_palawan_instapay)
 *     is the actual InstaPay bank-transfer rail: the customer is shown the
 *     merchant's virtual account details and completes a real-time bank
 *     transfer from their own banking app — no QR scan involved. (Flow
 *     description corroborated via web search summarizing HitPay's
 *     InstaPay/OTC docs; HitPay's own OTC page does not itself narrate the
 *     checkout UX but confirms online support and T+1 wallet crediting.)
 *
 * This is corroborated by the fee schedule: HitPay's PH pricing page
 * (https://hitpayapp.com/ph/pricing) lists "QRPh: 1% or ₱20, whichever is
 * higher" and "InstaPay: 1.5% or ₱35, whichever is higher" as two distinct
 * line items with different rates — matching the business owner's
 * already-verified screenshot rates exactly to qrph_netbank and
 * upay_instapay respectively (not to two labels for one code).
 *
 * CONCLUSION: this integration's "InstaPay" option should route through
 * `upay_instapay`, and the separate "QRPh" option through `qrph_netbank`.
 * Confidence: high (primary-source doc table + fee-rate cross-check), but
 * NOT sandbox-transaction-verified — recommend a human smoke-test of an
 * `upay_instapay` payment request against the HitPay sandbox before
 * processing a real customer payment in production (see Task 3+).
 *
 * ---------------------------------------------------------------------------
 * UNRESOLVED: whether VAT is added on top of the listed fee rates
 * ---------------------------------------------------------------------------
 * HitPay's PH pricing page (https://hitpayapp.com/ph/pricing) states "Rates
 * exclude VAT" as a blanket disclaimer next to the pricing table (and
 * similar "Price excludes VAT" notes for hardware). The page does NOT state
 * whether this means:
 *   (a) HitPay deducts an additional VAT amount from the merchant's payout
 *       on top of the listed percentage (e.g. card fee becomes effectively
 *       3% + ₱15 + 12% VAT-on-the-fee), or
 *   (b) "excludes VAT" is purely a merchant-side tax/accounting disclosure
 *       (HitPay's fee is itself subject to VAT that the merchant must
 *       account for separately, e.g. via official receipt / input VAT
 *       claim) that does NOT change what HitPay actually deducts per
 *       transaction.
 * No HitPay FAQ, blog post, or docs page found during this research states
 * the deduction mechanics explicitly. Targeted searches for "HitPay
 * Philippines VAT fee breakdown" and similar did not surface a definitive
 * answer.
 *
 * Per the task brief's guidance, standard payment-gateway convention is that
 * "excludes VAT" on a fee schedule DOES mean VAT is added on top as a
 * separate deduction (this is the safer assumption to flag, not to encode
 * silently). This file does NOT bake in a VAT multiplier — HITPAY_FEE_TABLE
 * below reflects the listed rates only. Task 2's fee-calculation function
 * and/or a human must confirm this with HitPay support or by inspecting a
 * real transaction's fee breakdown in the HitPay dashboard before this
 * integration goes live, to avoid under-charging the client and leaving the
 * business out of pocket by ~12% of the fee amount on every transaction.
 *
 * ACTION REQUIRED (human, pre-production): log into the HitPay PH dashboard,
 * run one real or sandbox transaction per method, and check the fee
 * breakdown/settlement report to see the actual amount deducted vs. the
 * rate below. Alternatively, ask HitPay support directly: "Is VAT deducted
 * from my payout in addition to the listed processing fee percentage, or is
 * 'excludes VAT' just a tax-invoice note?"
 *
 * ---------------------------------------------------------------------------
 * RESOLVED: sandbox credential availability
 * ---------------------------------------------------------------------------
 * HitPay provides a fully separate sandbox environment that does NOT
 * require a real business account or any verification/approval:
 *   - Sign up at https://dashboard.sandbox.hit-pay.com/register with
 *     placeholder/dummy business details (docs explicitly say "no real
 *     data required"; choose Singapore as the business country during
 *     signup regardless of the merchant's real country).
 *   - Confirm email to activate, then log in at
 *     https://dashboard.sandbox.hit-pay.com/login.
 *   - Generate a Business API Key + Salt from the sandbox dashboard's
 *     Settings -> API Keys section.
 *   - Sandbox API base URL: https://api.sandbox.hit-pay.com (vs. production
 *     api.hit-pay.com). Point `HITPAY_API_URL` at this host for dev/test.
 *   (Source: https://docs.hitpayapp.com/apis/guide/sandbox)
 *
 * This means Tasks 2-5 are NOT blocked on the business owner's real HitPay
 * account signup/approval — a developer can self-register a sandbox account
 * immediately for end-to-end testing. The business owner's real production
 * account/API keys are still required before go-live, but that is a
 * separate, later concern from development-time testing.
 * ---------------------------------------------------------------------------
 */

/**
 * The four HitPay payment-method identifiers this integration supports,
 * mapped from our internal method keys to HitPay's API enum values.
 *
 * Source for `card`, `gcash`, `qrph`: HitPay's official payment-methods
 * reference (https://docs.hitpayapp.com/apis/guide/payment-methods-reference),
 * Philippines table — already verified in planning, re-confirmed above.
 *
 * Source for `instapay`: same reference table, row "InstaPay" ->
 * `upay_instapay` — see the "RESOLVED: QRPh vs. InstaPay" comment block
 * above for full reasoning on why this (not `qrph_netbank`) is correct.
 */
export const HITPAY_PAYMENT_METHODS = {
  card: "card_cybersource",
  gcash: "gcash",
  qrph: "qrph_netbank",
  instapay: "upay_instapay",
} as const;

export type HitPayMethodKey = keyof typeof HITPAY_PAYMENT_METHODS;
export type HitPayMethodCode =
  (typeof HITPAY_PAYMENT_METHODS)[HitPayMethodKey];

/**
 * Fee formula per method: `percent` of the amount, plus/or a flat fee in
 * centavos (1 PHP = 100 centavos), per HitPay's PH pricing page
 * (https://hitpayapp.com/ph/pricing), confirmed against the business
 * owner's own screenshot of the same page (already verified pre-task).
 *
 * `minimumFlat: true` means the fee is `max(amount * percent, flatCents)`
 * ("whichever is higher"); `minimumFlat: false` means the fee is
 * `amount * percent + flatCents` (percent plus a flat add-on).
 *
 * IMPORTANT: these rates do NOT include any VAT adjustment. See the
 * "UNRESOLVED: VAT" comment block above — this is an open item that must be
 * confirmed with HitPay before this table is trusted to make the business
 * whole on every transaction. If VAT is confirmed to be deducted on top,
 * this table (or the consuming calculation in Task 2) will need a VAT
 * multiplier added.
 */
export const HITPAY_FEE_TABLE: Record<
  HitPayMethodKey,
  { percent: number; flatCents: number; minimumFlat: boolean }
> = {
  card: { percent: 0.03, flatCents: 1500, minimumFlat: false }, // 3% + ₱15
  gcash: { percent: 0.023, flatCents: 0, minimumFlat: false }, // 2.3%, no flat component
  qrph: { percent: 0.01, flatCents: 2000, minimumFlat: true }, // 1% or ₱20, whichever is higher
  instapay: { percent: 0.015, flatCents: 3500, minimumFlat: true }, // 1.5% or ₱35, whichever is higher
};
