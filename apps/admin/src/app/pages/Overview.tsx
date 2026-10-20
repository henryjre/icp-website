import { useEffect, useState } from "react";
import { Link } from "react-router";
import { useAuth } from "../lib/authContext";
import {
  ApiClientError,
  fetchBillingOverview,
  fetchDoStats,
  type BillingOverview,
  type DoStats,
} from "../lib/api";

const currencyFormatter = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
});

const dateFormatter = new Intl.DateTimeFormat("en-PH", {
  year: "numeric",
  month: "long",
  day: "numeric",
});

export function formatCents(cents: number): string {
  return currencyFormatter.format(cents / 100);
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

function StatCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <p className="text-sm font-medium text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-slate-900">{value}</p>
      {hint ? <p className="mt-1 text-xs text-slate-400">{hint}</p> : null}
    </div>
  );
}

function UsageBar({ label, usedBytes, totalBytes }: { label: string; usedBytes: number; totalBytes: number }) {
  const percent = totalBytes > 0 ? Math.min(100, (usedBytes / totalBytes) * 100) : 0;
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <p className="text-sm font-medium text-slate-600">{label}</p>
        <p className="text-sm text-slate-400">
          {formatBytes(usedBytes)} / {formatBytes(totalBytes)}
        </p>
      </div>
      <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
        <div className="h-full rounded-full bg-slate-700" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

export default function Overview() {
  const { logout } = useAuth();
  const [overview, setOverview] = useState<BillingOverview | null>(null);
  const [doStats, setDoStats] = useState<DoStats | null>(null);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [doStatsError, setDoStatsError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const [overviewResult, doStatsResult] = await Promise.allSettled([
        fetchBillingOverview(),
        fetchDoStats(),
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

      setLoading(false);
    }

    load();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-start justify-between px-6 py-6">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">ICP-FNET Engineering Admin</h1>
            <p className="text-sm text-slate-500">Account overview</p>
            <nav className="mt-3 flex gap-4 text-sm font-medium text-slate-500">
              <Link to="/" className="text-slate-900">
                Overview
              </Link>
              <Link to="/payment-methods" className="hover:text-slate-900">
                Payment Methods
              </Link>
              <Link to="/subscription" className="hover:text-slate-900">
                Subscription
              </Link>
              <Link to="/invoices" className="hover:text-slate-900">
                Invoices
              </Link>
              <Link to="/audit-log" className="hover:text-slate-900">
                Audit Log
              </Link>
              <Link to="/site-access" className="hover:text-slate-900">
                Site Access
              </Link>
            </nav>
          </div>
          <button
            type="button"
            onClick={logout}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100"
          >
            Sign out
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-6 py-10">
        {loading ? (
          <p className="text-slate-500">Loading…</p>
        ) : (
          <div className="space-y-10">
            <section>
              <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-slate-500">
                Account summary
              </h2>
              {overviewError ? (
                <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                  {overviewError}
                </p>
              ) : overview ? (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <StatCard label="Outstanding balance" value={formatCents(overview.outstandingBalanceCents)} />
                  <StatCard label="Next billing date" value={formatDate(overview.nextBillingDate)} />
                  <StatCard
                    label="Last payment received"
                    value={overview.lastPaymentReceivedAt ? formatDate(overview.lastPaymentReceivedAt) : "—"}
                  />
                </div>
              ) : null}
            </section>

            <section>
              <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-slate-500">
                Infrastructure status
              </h2>
              {doStatsError ? (
                <p className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-700">
                  {doStatsError}
                </p>
              ) : doStats ? (
                <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div>
                    <p className="text-sm font-medium text-slate-600">CPU usage</p>
                    <p className="mt-1 text-2xl font-semibold text-slate-900">{doStats.cpuPercent.toFixed(1)}%</p>
                  </div>
                  <UsageBar label="Memory" usedBytes={doStats.ramUsedBytes} totalBytes={doStats.ramTotalBytes} />
                  <UsageBar label="Disk" usedBytes={doStats.diskUsedBytes} totalBytes={doStats.diskTotalBytes} />
                  <div>
                    <p className="text-sm font-medium text-slate-600">Spaces storage used</p>
                    <p className="mt-1 text-sm text-slate-400">{formatBytes(doStats.spacesUsedBytes)}</p>
                  </div>
                </div>
              ) : null}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
