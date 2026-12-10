// Billing is yearly: each period runs April through March and is invoiced on the last day of April.
export const BILLING_FIRST_YEAR = 2026;
export const BILLING_START_MONTH = 4; // April

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

// The day a period's invoice is issued: the last day of its start month (April 30).
export function invoiceIssueDate(year: number): Date {
  return new Date(year, BILLING_START_MONTH, 0);
}

// Years whose invoice is due by `now`, oldest first.
export function dueBillingYears(now = new Date()): number[] {
  const years: number[] = [];
  for (let year = BILLING_FIRST_YEAR; invoiceIssueDate(year) <= now; year += 1) years.push(year);
  return years;
}

export function nextInvoiceDate(now = new Date()): Date {
  const year = Math.max(BILLING_FIRST_YEAR, now.getFullYear());
  return invoiceIssueDate(year) > now ? invoiceIssueDate(year) : invoiceIssueDate(year + 1);
}

// "April 2026 – March 2027" (or "Apr 2026 – Mar 2027" when short): the 12 months starting at year/month.
export function periodLabel(year: number, month: number, short = false): string {
  const name = (m: number) => {
    const full = MONTH_NAMES[m - 1] ?? String(m);
    return short ? full.slice(0, 3) : full;
  };
  const endMonth = month === 1 ? 12 : month - 1;
  const endYear = month === 1 ? year : year + 1;
  return `${name(month)} ${year} – ${name(endMonth)} ${endYear}`;
}
