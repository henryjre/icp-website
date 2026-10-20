import { useEffect, useState } from "react";
import { Link } from "react-router";
import {
  ApiClientError,
  downloadStatementPdf,
  fetchBillingOverview,
  fetchDoStats,
  fetchInvoices,
  type BillingOverview,
  type DoStats,
  type Invoice,
  type PaymentMethod,
} from "../lib/api";
import { Sidebar } from "../components/Sidebar";

const currencyFormatter = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
});

const dateFormatter = new Intl.DateTimeFormat("en-PH", {
  year: "numeric",
  month: "long",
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

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return dateFormatter.format(date);
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 GB";
  const gb = bytes / 1024 ** 3;
  return `${gb.toFixed(1)} GB`;
}

function UsageMeter({
  label,
  usedBytes,
  totalBytes,
  color,
}: {
  label: string;
  usedBytes: number;
  totalBytes: number;
  color: string;
}) {
  const percent = totalBytes > 0 ? Math.min(100, Math.round((usedBytes / totalBytes) * 100)) : 0;
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between text-xs">
        <span className="font-semibold text-brand-text-muted">{label}</span>
        <span className="tabular-nums-money font-bold text-brand-primary">
          {percent}%
          <span className="ml-1 font-medium text-slate-400">
            {formatBytes(usedBytes)} / {formatBytes(totalBytes)}
          </span>
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-brand-bg">
        <div
          className="h-full rounded-full transition-[width] duration-700 ease-out"
          style={{ width: `${percent}%`, backgroundColor: color }}
        />
      </div>
    </div>
  );
}

const METHOD_ICON: Record<PaymentMethod["type"], { bg: string; fg: string; path: JSX.Element }> = {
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

function statusAccent(status: Invoice["status"]) {
  return status === "Paid"
    ? { bar: "#6cc24a", dot: "#6cc24a", text: "#59aa38", bg: "#e8f6e0", label: "Paid" }
    : { bar: "#d4183d", dot: "#d4183d", text: "#d4183d", bg: "#fbe6ea", label: "Unpaid" };
}

export default function Overview() {
  const [overview, setOverview] = useState<BillingOverview | null>(null);
  const [doStats, setDoStats] = useState<DoStats | null>(null);
  const [recentInvoices, setRecentInvoices] = useState<Invoice[] | null>(null);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [doStatsError, setDoStatsError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloadingStatement, setDownloadingStatement] = useState(false);
  const [statementError, setStatementError] = useState<string | null>(null);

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
        const sorted = [...invoicesResult.value].sort(
          (a, b) => b.year - a.year || b.month - a.month,
        );
        setRecentInvoices(sorted.slice(0, 3));
      }

      setLoading(false);
    }

    load();
    return () => {
      cancelled = true;
    };
  }, []);

  const unpaidCount = recentInvoices?.filter((i) => i.status === "Unpaid").length ?? 0;
  const paymentMethods = overview?.paymentMethods ?? [];

  async function handleDownloadStatement() {
    setStatementError(null);
    setDownloadingStatement(true);
    try {
      const blob = await downloadStatementPdf();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = "statement-outstanding-balance.pdf";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(objectUrl);
    } catch (err) {
      setStatementError(err instanceof ApiClientError ? err.message : "Failed to download statement.");
    } finally {
      setDownloadingStatement(false);
    }
  }

  return (
    <div className="flex min-h-screen w-full bg-brand-bg">
      <Sidebar />

      <main className="min-w-0 flex-[999_1_820px] px-9 py-8">
        <h1 className="animate-[riseIn_0.5s_cubic-bezier(0.25,0.46,0.45,0.94)_both] text-xl font-bold text-brand-primary">
          Overview
        </h1>

        {loading ? (
          <p className="mt-6 text-sm text-slate-400">Loading…</p>
        ) : (
          <div className="mt-6 flex flex-col gap-6">
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              {/* Balance hero */}
              <div className="relative animate-[riseIn_0.5s_cubic-bezier(0.25,0.46,0.45,0.94)_both] overflow-hidden rounded-2xl bg-brand-primary p-8">
                <div
                  className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full"
                  style={{ background: "radial-gradient(circle, rgba(41,170,226,0.18), transparent 70%)" }}
                />
                {overviewError ? (
                  <p className="relative text-sm text-red-200">{overviewError}</p>
                ) : overview ? (
                  <div className="relative flex flex-col gap-4">
                    <p className="text-xs font-semibold text-indigo-200">
                      Outstanding balance
                      {overview.nextBillingDate ? ` · since March 2026` : ""}
                    </p>
                    <p className="tabular-nums-money text-[44px] font-bold leading-none text-white">
                      {formatCents(overview.outstandingBalanceCents).replace(/\.\d{2}$/, "")}
                      <span className="text-2xl text-indigo-200">
                        {formatCents(overview.outstandingBalanceCents).match(/\.\d{2}$/)?.[0] ?? ""}
                      </span>
                    </p>
                    <p className="text-[13px] text-indigo-200">
                      {unpaidCount > 0 ? `${unpaidCount} of the last 3 invoices unpaid` : "All recent invoices paid"}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-3">
                      <Link
                        to="/pay"
                        className="inline-flex w-fit min-h-11 items-center justify-center rounded-xl bg-brand-gold px-6 font-bold text-brand-primary transition-colors hover:bg-brand-gold-hover active:translate-y-px"
                      >
                        Pay now
                      </Link>
                      <button
                        type="button"
                        onClick={handleDownloadStatement}
                        disabled={downloadingStatement}
                        className="inline-flex w-fit min-h-11 items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-5 font-semibold text-white transition-colors hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                          <path d="M12 3v12m0 0l4-4m-4 4l-4-4M3 17v2a2 2 0 002 2h14a2 2 0 002-2v-2" />
                        </svg>
                        {downloadingStatement ? "Preparing…" : "Download invoice"}
                      </button>
                    </div>
                    {statementError ? <p className="text-xs text-red-200">{statementError}</p> : null}
                  </div>
                ) : null}
              </div>

              {/* Infra card */}
              <div className="animate-[riseIn_0.5s_cubic-bezier(0.25,0.46,0.45,0.94)_0.08s_both] rounded-2xl border border-brand-border bg-white p-7">
                <p className="text-sm font-bold text-brand-primary">What your subscription covers</p>
                <p className="mt-0.5 text-xs text-brand-text-muted">Live server resources, updated every minute</p>

                {doStatsError ? (
                  <p className="mt-4 text-sm text-amber-700">{doStatsError}</p>
                ) : doStats ? (
                  <div className="mt-4 flex flex-col gap-3.5">
                    <div>
                      <div className="mb-1.5 flex items-baseline justify-between text-xs">
                        <span className="font-semibold text-brand-text-muted">CPU</span>
                        <span className="tabular-nums-money font-bold text-brand-primary">
                          {doStats.cpuPercent.toFixed(0)}%
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-brand-bg">
                        <div
                          className="h-full rounded-full bg-brand-accent transition-[width] duration-700 ease-out"
                          style={{ width: `${Math.min(100, doStats.cpuPercent)}%` }}
                        />
                      </div>
                    </div>
                    <UsageMeter
                      label="Memory"
                      usedBytes={doStats.ramUsedBytes}
                      totalBytes={doStats.ramTotalBytes}
                      color="#29aae2"
                    />
                    <UsageMeter
                      label="Storage"
                      usedBytes={doStats.diskUsedBytes}
                      totalBytes={doStats.diskTotalBytes}
                      color="#29aae2"
                    />
                  </div>
                ) : null}
              </div>
            </div>

            {/* Ways to pay — compact strip */}
            {paymentMethods.length > 0 ? (
              <div className="animate-[riseIn_0.5s_cubic-bezier(0.25,0.46,0.45,0.94)_0.16s_both] flex flex-wrap items-center gap-4 rounded-2xl border border-brand-border bg-white px-5 py-4">
                <span className="whitespace-nowrap text-xs font-bold text-brand-primary">Ways to pay</span>
                <div className="flex flex-1 flex-wrap items-center gap-3">
                  {paymentMethods.map((method) => {
                    const icon = METHOD_ICON[method.type];
                    return (
                      <div key={method.id} className="flex items-center gap-1.5 text-xs text-brand-text-muted">
                        <span
                          className="flex h-[22px] w-[22px] items-center justify-center rounded-md"
                          style={{ backgroundColor: icon.bg }}
                        >
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={icon.fg} strokeWidth={2.5}>
                            {icon.path}
                          </svg>
                        </span>
                        {method.label}
                      </div>
                    );
                  })}
                </div>
                <Link
                  to="/payment-methods"
                  className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-brand-secondary transition-colors hover:bg-brand-bg"
                >
                  View details →
                </Link>
              </div>
            ) : null}

            {/* Recent invoices preview */}
            {recentInvoices && recentInvoices.length > 0 ? (
              <div className="animate-[riseIn_0.5s_cubic-bezier(0.25,0.46,0.45,0.94)_0.24s_both] overflow-hidden rounded-2xl border border-brand-border bg-white">
                <div className="flex items-center justify-between border-b border-brand-bg px-6 py-[18px]">
                  <span className="text-sm font-bold text-brand-primary">Recent invoices</span>
                  <Link to="/invoices" className="text-xs font-semibold text-brand-secondary">
                    View all →
                  </Link>
                </div>
                {recentInvoices.map((invoice, idx) => {
                  const accent = statusAccent(invoice.status);
                  return (
                    <Link
                      key={invoice.id}
                      to="/invoices"
                      className={`flex items-center gap-3.5 px-6 py-3.5 transition-colors hover:bg-brand-bg ${
                        idx < recentInvoices.length - 1 ? "border-b border-brand-bg" : ""
                      }`}
                      style={{ borderLeft: `3px solid ${accent.bar}` }}
                    >
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: accent.dot }} />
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
                    </Link>
                  );
                })}
              </div>
            ) : null}
          </div>
        )}
      </main>
    </div>
  );
}
