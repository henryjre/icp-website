import { useEffect, useState } from "react";
import { useAuth } from "../lib/authContext";
import { Sidebar } from "../components/Sidebar";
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
  const { token } = useAuth();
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
    <div className="flex min-h-screen w-full bg-brand-bg">
      <Sidebar />

      <main className="min-w-0 flex-[999_1_820px] px-9 py-8">
        <h1 className="text-xl font-bold text-brand-primary">Audit log</h1>
        <p className="mt-0.5 text-xs text-brand-text-muted">Recent admin actions</p>

        <div className="mt-6">
          {loading ? (
            <p className="text-sm text-slate-400">Loading…</p>
          ) : error ? (
            <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>
          ) : entries && entries.length > 0 ? (
            <div className="overflow-hidden rounded-2xl border border-brand-border bg-white">
              {entries.map((entry, idx) => (
                <div
                  key={entry.id}
                  className={`px-5 py-3.5 ${idx < entries.length - 1 ? "border-b border-brand-bg" : ""}`}
                >
                  <div className="flex items-baseline justify-between gap-4">
                    <p className="text-[13px] font-semibold text-brand-primary">{entry.action}</p>
                    <p className="tabular-nums-money whitespace-nowrap text-[11px] text-slate-400">
                      {formatOccurredAt(entry.occurredAt)}
                    </p>
                  </div>
                  <p className="mt-0.5 text-[13px] text-brand-text-muted">{entry.details}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-slate-400">No audit log entries yet.</p>
          )}
        </div>
      </main>
    </div>
  );
}
