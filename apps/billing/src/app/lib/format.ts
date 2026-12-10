// Money, period and date formatting shared by the billing pages.

const currency = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" });
const longDate = new Intl.DateTimeFormat("en-PH", { year: "numeric", month: "long", day: "numeric" });

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function formatCents(cents: number): string {
  return currency.format(cents / 100);
}

// A billing period is the 12 months from year/month: "April 2026 – March 2027".
export function formatPeriod(year: number, month: number): string {
  const name = (m: number) => MONTH_NAMES[m - 1] ?? String(m);
  return month === 1 ? `${name(1)} – ${name(12)} ${year}` : `${name(month)} ${year} – ${name(month - 1)} ${year + 1}`;
}

export function formatDate(value: string | Date): string {
  return longDate.format(new Date(value));
}

// Reviewer notes are free text: capitalise them and end them with a full stop so they read as a sentence.
export function sentence(text: string): string {
  const trimmed = text.trim();
  const capped = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  return /[.!?]$/.test(capped) ? capped : `${capped}.`;
}

/** Pesos as typed ("15000", "15,000.50", "₱ 15,000") to centavos; null when it isn't a positive amount. */
export function parsePesos(text: string): number | null {
  const cleaned = text.replace(/[₱,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const cents = Math.round(Number(cleaned) * 100);
  return cents > 0 ? cents : null;
}

/** Centavos as the amount field shows them: "15000.00". */
export const pesosInput = (cents: number) => (cents / 100).toFixed(2);
