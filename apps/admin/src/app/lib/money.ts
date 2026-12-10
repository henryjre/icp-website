// shortcut: same as apps/billing/src/app/lib/format.ts parsePesos/pesosInput; share them if a third app needs them.

/** Pesos as typed ("15000", "15,000.50", "₱ 15,000") to centavos; null when it isn't a positive amount. */
export function parsePesos(text: string): number | null {
  const cleaned = text.replace(/[₱,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const cents = Math.round(Number(cleaned) * 100);
  return cents > 0 ? cents : null;
}

/** Centavos as an amount field shows them: "15000.00". */
export const pesosInput = (cents: number) => (cents / 100).toFixed(2);
