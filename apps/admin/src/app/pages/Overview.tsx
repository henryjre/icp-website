import { useEffect, useState } from "react";
import { Link } from "react-router";
import {
  ApiClientError,
  fetchBillingOverview,
  fetchDoStats,
  fetchInvoices,
  type BillingOverview,
  type DoStats,
  type Invoice,
} from "../lib/api";
import { Sidebar } from "../components/Sidebar";

const currencyFormatter = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
});

const dateFormatter = new Intl.DateTimeFormat("en-PH", {
  month: "short",
  day: "numeric",
});

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function formatCents(cents: number): string {
  return currencyFormatter.format(cents / 100);
}

export function formatPeriod(year: number, month: number): string {
  const name = MONTH_NAMES[month - 1] ?? String(month);
  return `${name} ${year}`;
}

function formatShortDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return dateFormatter.format(date);
}

function statusAccent(status: Invoice["status"]) {
  return status === "Paid"
    ? { bar: "#6cc24a", text: "#59aa38", bg: "#e8f6e0", label: "Paid" }
    : { bar: "#d4183d", text: "#d4183d", bg: "#fbe6ea", label: "Unpaid" };
}

export default function Overview() {
  const [overview, setOverview] = useState<BillingOverview | null>(null);
  const [doStats, setDoStats] = useState<DoStats | null>(null);
  const [recentInvoices, setRecentInvoices] = useState<Invoice[] | null>(null);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [doStatsError, setDoStatsError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const [overviewResult, doStatsResult, invoicesResult] = await Promise.allSettled([
        fetchBillingOverview(),
        fetchDoStats(),
        fetchInvoices(),
      ]);

      if (cancelled) return;

      if (overviewResult.status === "fulfilled") {
        setOverview(overviewResult.value);
      } else {
        const error = overviewResult.reason;
        setOverviewError(error instanceof ApiClientError ? error.message : "Failed to load billing overview.");
      }

      if (doStatsResult.status === "fulfilled") {
        setDoStats(doStatsResult.value);
      } else {
        const error = doStatsResult.reason;
        setDoStatsError(error instanceof ApiClientError ? error.message : "Infrastructure stats are unavailable.");
      }

      if (invoicesResult.status === "fulfilled") {
        const sorted = [...invoicesResult.value.items].sort(
          (a, b) => b.year - a.year || b.month - a.month,
        );
        setRecentInvoices(sorted.slice(0, 2));
      }

      setLoading(false);
    }

    load();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="flex min-h-screen w-full bg-brand-bg">
      <Sidebar />

      <main className="min-w-0 flex-[999_1_820px] px-9 py-8">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-brand-primary">Overview</h1>
            <p className="mt-0.5 text-xs text-brand-text-muted">
              {overview?.nextBillingDate
                ? `Next billing: ${new Intl.DateTimeFormat("en-PH", { month: "long", day: "numeric", year: "numeric" }).format(new Date(overview.nextBillingDate))}`
                : ""}
            </p>
          </div>
        </div>

        {loading ? (
          <p className="mt-6 text-sm text-slate-400">Loading…</p>
        ) : (
          <div className="mt-6 flex flex-col gap-6">
            {overviewError ? (
              <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{overviewError}</p>
            ) : overview ? (
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-xl border border-brand-border border-l-[3px] bg-white p-[18px]" style={{ borderLeftColor: "#d4183d" }}>
                  <p className="text-[11px] font-semibold text-brand-text-muted">Outstanding balance</p>
                  <p className="tabular-nums-money mt-1.5 text-2xl font-bold text-brand-primary">
                    {formatCents(overview.outstandingBalanceCents)}
                  </p>
                  <p className="mt-1 text-[11px] text-brand-text-muted">
                    {recentInvoices?.some((i) => i.status === "Unpaid") ? "Unpaid invoices on file" : "All settled"}
                  </p>
                </div>

                <div className="rounded-xl border border-brand-border border-l-[3px] bg-white p-[18px]" style={{ borderLeftColor: "#29aae2" }}>
                  <p className="text-[11px] font-semibold text-brand-text-muted">Next billing</p>
                  <p className="tabular-nums-money mt-1.5 text-2xl font-bold text-brand-primary">
                    {overview.nextBillingDate ? formatShortDate(overview.nextBillingDate) : "—"}
                  </p>
                  <p className="mt-1 text-[11px] text-brand-text-muted">Auto-generated monthly</p>
                </div>

                <div className="rounded-xl border border-brand-border border-l-[3px] bg-white p-[18px]" style={{ borderLeftColor: "#6cc24a" }}>
                  <p className="text-[11px] font-semibold text-brand-text-muted">Last payment</p>
                  <p className="tabular-nums-money mt-1.5 text-2xl font-bold text-brand-primary">
                    {overview.lastPaymentReceivedAt ? formatShortDate(overview.lastPaymentReceivedAt) : "—"}
                  </p>
                  <p className="mt-1 text-[11px] text-brand-text-muted">Most recent received</p>
                </div>

                <div className="rounded-xl border border-brand-border border-l-[3px] bg-white p-[18px]" style={{ borderLeftColor: "#f5c518" }}>
                  <p className="text-[11px] font-semibold text-brand-text-muted">Server load</p>
                  <p className="tabular-nums-money mt-1.5 text-2xl font-bold text-brand-primary">
                    {doStats ? `${doStats.cpuPercent.toFixed(0)}%` : "—"}
                  </p>
                  <p className="mt-1 text-[11px] text-brand-text-muted">
                    {doStats
                      ? `${(doStats.ramUsedBytes / 1024 ** 3).toFixed(1)} / ${(doStats.ramTotalBytes / 1024 ** 3).toFixed(1)} GB memory`
                      : doStatsError ?? "Unavailable"}
                  </p>
                </div>
              </div>
            ) : null}

            {/* Recent invoices preview */}
            {recentInvoices && recentInvoices.length > 0 ? (
              <div className="overflow-hidden rounded-2xl border border-brand-border bg-white">
                <div className="flex items-center justify-between border-b border-brand-bg px-5 py-3.5">
                  <span className="text-[13px] font-bold text-brand-primary">Invoices</span>
                  <Link to="/invoices" className="text-xs font-semibold text-brand-secondary">
                    View all
                  </Link>
                </div>
                {recentInvoices.map((invoice, idx) => {
                  const accent = statusAccent(invoice.status);
                  return (
                    <div
                      key={invoice.id}
                      className={`flex items-center gap-3 px-5 py-3 ${
                        idx < recentInvoices.length - 1 ? "border-b border-brand-bg" : ""
                      }`}
                      style={{ borderLeft: `3px solid ${accent.bar}` }}
                    >
                      <span className="flex-1 text-[13px] font-semibold text-brand-primary">
                        {formatPeriod(invoice.year, invoice.month)}
                      </span>
                      <span className="tabular-nums-money w-24 text-right text-[13px] text-brand-text-muted">
                        {formatCents(invoice.amountCents)}
                      </span>
                      <span
                        className="w-[68px] rounded-full py-0.5 text-center text-[11px] font-bold"
                        style={{ color: accent.text, backgroundColor: accent.bg }}
                      >
                        {accent.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : null}

            {/* Site access panel */}
            <Link
              to="/site-access"
              className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border px-6 py-5 transition-colors hover:border-rose-300"
              style={{ borderColor: "rgba(212,24,61,0.22)", backgroundColor: "#fef6f3" }}
            >
              <div className="flex items-center gap-3.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[9px]" style={{ backgroundColor: "#fbe6ea" }}>
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#d4183d" strokeWidth={2}>
                    <path d="M12 9v4M12 17h.01M10.3 3.9L2.5 17a1 1 0 00.9 1.5h17.2a1 1 0 00.9-1.5L13.7 3.9a1 1 0 00-1.7 0z" />
                  </svg>
                </div>
                <div>
                  <p className="text-[13px] font-bold text-brand-primary">icpfnetengineering.com is live</p>
                  <p className="mt-0.5 text-xs text-brand-text-muted">Manage production site access</p>
                </div>
              </div>
              <span
                className="rounded-[9px] border bg-white px-4 py-2.5 text-[13px] font-bold"
                style={{ borderColor: "rgba(212,24,61,0.35)", color: "#d4183d" }}
              >
                Manage →
              </span>
            </Link>
          </div>
        )}
      </main>
    </div>
  );
}
