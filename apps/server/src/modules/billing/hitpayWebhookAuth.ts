import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Verifies a HitPay webhook's HMAC-SHA256 signature against the raw request
 * body bytes.
 *
 * This is a pure, salt-agnostic function: the caller (the webhook route
 * handler) is responsible for sourcing the salt (e.g. from
 * `env.HITPAY_WEBHOOK_SALT`) and passing it in. Keeping the salt as an
 * explicit parameter — rather than reaching into env/config here — keeps
 * this function easy to unit-test and free of hidden dependencies.
 *
 * Never throws for a bad/missing/malformed signature — only returns `false`.
 * The salt and signature values are never logged, echoed, or interpolated
 * into any error or log output.
 */
export function verifyHitPaySignature(
  rawBody: Buffer,
  signatureHeader: string | undefined,
  salt: string,
): boolean {
  if (!signatureHeader) {
    return false;
  }

  const expectedHex = createHmac("sha256", salt).update(rawBody).digest("hex");
  const expected = Buffer.from(expectedHex, "hex");
  const provided = Buffer.from(signatureHeader, "hex");

  if (expected.length !== provided.length) {
    return false;
  }

  return timingSafeEqual(expected, provided);
}
