import { useEffect, useState } from "react";
import { Link } from "react-router";
import {
  ApiClientError,
  fetchBillingOverview,
  fetchInvoices,
  type BillingOverview,
  type Invoice,
  type PaymentMethod,
} from "../lib/api";
import { Sidebar } from "../components/Sidebar";
import { formatCents, formatPeriod } from "./Overview";

const METHOD_META: Record<PaymentMethod["type"], { bg: string; fg: string; path: JSX.Element }> = {
  Bank: {
    bg: "#e8edfc",
    fg: "#1a237e",
    path: (
      <>
        <rect x="3" y="7" width="18" height="12" rx="1" />
        <path d="M3 10h18M7 15h4" />
      </>
    ),
  },
  QRPh: {
    bg: "#d6f0fb",
    fg: "#29aae2",
    path: (
      <>
        <rect x="4" y="4" width="16" height="16" rx="2" />
        <path d="M9 9h.01M15 9h.01M9 15h.01M15 15h.01" />
      </>
    ),
  },
  Ewallet: {
    bg: "#e8f6e0",
    fg: "#59aa38",
    path: (
      <>
        <rect x="2" y="6" width="20" height="14" rx="2" />
        <circle cx="17" cy="13" r="2" />
      </>
    ),
  },
};

function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard access can fail (permissions, insecure context); the
      // value is still visible to copy by hand, so this is non-fatal.
    }
  }

  return (
    <div className="flex items-center justify-between">
      <div>
        <div className="text-[10px] text-slate-400">{label}</div>
        <div className="tabular-nums-money text-[15px] font-bold text-brand-primary">{value}</div>
      </div>
      <button
        type="button"
        onClick={copy}
        className="min-h-8 rounded-lg border border-brand-border bg-brand-bg px-3 text-[11px] font-semibold text-brand-text-muted transition-colors hover:bg-slate-100"
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

export default function Pay() {
  const [overview, setOverview] = useState<BillingOverview | null>(null);
  const [unpaidInvoices, setUnpaidInvoices] = useState<Invoice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedMethodId, setSelectedMethodId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const [overviewData, invoicesData] = await Promise.all([fetchBillingOverview(), fetchInvoices()]);
        if (cancelled) return;
        setOverview(overviewData);
        const unpaid = invoicesData
          .filter((i) => i.status === "Unpaid")
          .sort((a, b) => a.year - b.year || a.month - b.month);
        setUnpaidInvoices(unpaid);
        setSelectedMethodId(overviewData.paymentMethods[0]?.id ?? null);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof ApiClientError ? err.message : "Failed to load payment details.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, []);

  const selectedMethod = overview?.paymentMethods.find((m) => m.id === selectedMethodId) ?? null;
  const visibleInvoices = unpaidInvoices?.slice(0, 2) ?? [];
  const remainingCount = (unpaidInvoices?.length ?? 0) - visibleInvoices.length;
  const remainingCents = unpaidInvoices
    ? unpaidInvoices.slice(2).reduce((sum, inv) => sum + inv.amountCents, 0)
    : 0;

  return (
    <div className="flex min-h-screen w-full bg-brand-bg">
      <Sidebar />

      <main className="min-w-0 max-w-[760px] flex-[999_1_820px] px-9 py-8">
        <Link
          to="/"
          className="flex w-fit items-center gap-1.5 text-xs font-semibold text-brand-text-muted transition-colors hover:text-brand-primary"
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
            <path d="M15 18l-6-6 6-6" />
          </svg>
          Back to overview
        </Link>
        <h1 className="mt-1.5 text-xl font-bold text-brand-primary">Pay your balance</h1>

        {loading ? (
          <p className="mt-6 text-sm text-slate-400">Loading…</p>
        ) : error ? (
          <p className="mt-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>
        ) : overview ? (
          <div className="mt-6 flex flex-col gap-6">
            {/* Amount banner with itemized breakdown */}
            <div className="flex flex-col gap-3.5 rounded-2xl bg-brand-primary px-6 py-5">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <span className="text-xs font-semibold text-indigo-200">You&apos;re paying</span>
                <span className="tabular-nums-money text-[28px] font-bold text-white">
                  {formatCents(overview.outstandingBalanceCents)}
                </span>
              </div>
              {unpaidInvoices && unpaidInvoices.length > 0 ? (
                <>
                  <div className="h-px bg-white/10" />
                  <div className="flex flex-col gap-1.5">
                    {visibleInvoices.map((invoice) => (
                      <div key={invoice.id} className="flex items-center justify-between text-xs text-indigo-100">
                        <span>{formatPeriod(invoice.year, invoice.month)}</span>
                        <span className="tabular-nums-money">{formatCents(invoice.amountCents)}</span>
                      </div>
                    ))}
                    {remainingCount > 0 ? (
                      <div className="flex items-center justify-between text-xs text-indigo-200">
                        <span>
                          + {remainingCount} more unpaid invoice{remainingCount === 1 ? "" : "s"}
                        </span>
                        <span className="tabular-nums-money">{formatCents(remainingCents)}</span>
                      </div>
                    ) : null}
                  </div>
                </>
              ) : null}
            </div>

            {/* Step 1 */}
            <div className="flex flex-col gap-3.5">
              <div className="flex items-baseline gap-2.5">
                <span className="tabular-nums-money flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-sky-100 text-xs font-bold text-brand-secondary">
                  1
                </span>
                <span className="text-sm font-bold text-brand-primary">Choose how to pay</span>
              </div>

              <div className="ml-8 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                {overview.paymentMethods.map((method) => {
                  const meta = METHOD_META[method.type];
                  const selected = method.id === selectedMethodId;
                  return (
                    <button
                      key={method.id}
                      type="button"
                      onClick={() => setSelectedMethodId(method.id)}
                      className={`flex items-center gap-2.5 rounded-xl border-[1.5px] bg-white p-3.5 text-left transition-colors ${
                        selected ? "border-brand-primary bg-brand-bg" : "border-brand-border hover:border-brand-secondary"
                      }`}
                    >
                      <span
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md"
                        style={{ backgroundColor: meta.bg }}
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={meta.fg} strokeWidth={2}>
                          {meta.path}
                        </svg>
                      </span>
                      <span
                        className={`text-[13px] font-semibold ${selected ? "text-brand-primary" : "text-brand-text-muted"}`}
                      >
                        {method.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Step 2 */}
            {selectedMethod ? (
              <div className="flex flex-col gap-3.5">
                <div className="flex items-baseline gap-2.5">
                  <span className="tabular-nums-money flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-sky-100 text-xs font-bold text-brand-secondary">
                    2
                  </span>
                  <span className="text-sm font-bold text-brand-primary">Send the transfer</span>
                </div>

                <div className="ml-8 flex flex-col gap-3.5 rounded-2xl border border-brand-border bg-white px-6 py-5">
                  {selectedMethod.imageUrl ? (
                    <img
                      src={selectedMethod.imageUrl}
                      alt={`${selectedMethod.label} QR code`}
                      className="h-40 w-40 self-center rounded-xl border border-brand-bg object-contain"
                    />
                  ) : null}
                  {selectedMethod.details ? (
                    <p className="whitespace-pre-line text-[13px] leading-relaxed text-brand-text-muted">
                      {selectedMethod.details}
                    </p>
                  ) : null}
                  <div className="h-px bg-brand-bg" />
                  <CopyField label="Amount" value={formatCents(overview.outstandingBalanceCents)} />
                </div>
              </div>
            ) : null}

            {/* Step 3 */}
            <div className="flex flex-col gap-3.5">
              <div className="flex items-baseline gap-2.5">
                <span className="tabular-nums-money flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-green-100 text-xs font-bold text-brand-accent-strong">
                  3
                </span>
                <span className="text-sm font-bold text-brand-primary">We&apos;ll confirm it</span>
              </div>
              <div className="ml-8 flex items-start gap-3 rounded-xl border border-amber-300/40 bg-amber-50 px-5 py-4">
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#b08a00"
                  strokeWidth={2}
                  className="mt-0.5 shrink-0"
                >
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 8v5M12 16h.01" />
                </svg>
                <p className="text-[13px] leading-relaxed text-amber-900">
                  Once we see your transfer, we&apos;ll mark it paid and your balance will update here — usually
                  within one business day. No need to send a receipt, but you&apos;re welcome to.
                </p>
              </div>
            </div>
          </div>
        ) : null}
      </main>
    </div>
  );
}
