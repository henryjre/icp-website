import { useEffect, useState } from "react";
import { Link } from "react-router";
import { useAuth } from "../lib/authContext";
import { ApiClientError, fetchAuditLog, type BillingAuditLogEntry } from "../lib/api";

const dateTimeFormatter = new Intl.DateTimeFormat("en-PH", {
  dateStyle: "medium",
  timeStyle: "short",
});

function formatOccurredAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return dateTimeFormatter.format(date);
}

export default function AuditLog() {
  const { token, logout } = useAuth();
  const [entries, setEntries] = useState<BillingAuditLogEntry[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;

    let cancelled = false;
    async function load() {
      try {
        const { items } = await fetchAuditLog(token as string);
        if (!cancelled) {
          setEntries(items);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof ApiClientError ? err.message : "Failed to load audit log.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-start justify-between px-6 py-6">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">ICP-FNET Engineering Admin</h1>
            <p className="text-sm text-slate-500">Audit log</p>
            <nav className="mt-3 flex gap-4 text-sm font-medium text-slate-500">
              <Link to="/" className="hover:text-slate-900">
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
              <Link to="/audit-log" className="text-slate-900">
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
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-slate-500">Recent admin actions</h2>
        {loading ? (
          <p className="text-slate-500">Loading…</p>
        ) : error ? (
          <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>
        ) : entries && entries.length > 0 ? (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <ul className="divide-y divide-slate-100">
              {entries.map((entry) => (
                <li key={entry.id} className="px-5 py-4">
                  <div className="flex items-baseline justify-between gap-4">
                    <p className="text-sm font-medium text-slate-900">{entry.action}</p>
                    <p className="whitespace-nowrap text-xs text-slate-400">{formatOccurredAt(entry.occurredAt)}</p>
                  </div>
                  <p className="mt-0.5 text-sm text-slate-500">{entry.details}</p>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-slate-500">No audit log entries yet.</p>
        )}
      </main>
    </div>
  );
}
