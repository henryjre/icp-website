import { useEffect, useState } from "react";
import { useAuth } from "../lib/authContext";
import { Sidebar } from "../components/Sidebar";
import { ApiClientError, downloadInvoicePdf, fetchInvoices, markInvoicePaid, type Invoice } from "../lib/api";
import { formatCents } from "./Overview";

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function formatPeriod(year: number, month: number): string {
  const name = MONTH_NAMES[month - 1] ?? String(month);
  return `${name} ${year}`;
}

function statusAccent(status: Invoice["status"]) {
  return status === "Paid"
    ? { bar: "#6cc24a", text: "#59aa38", bg: "#e8f6e0", label: "Paid" }
    : { bar: "#d4183d", text: "#d4183d", bg: "#fbe6ea", label: "Unpaid" };
}

export default function Invoices() {
  const { token } = useAuth();
  const [invoices, setInvoices] = useState<Invoice[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pendingActionId, setPendingActionId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  async function load() {
    try {
      const { items } = await fetchInvoices();
      // Server returns newest-first; show oldest-first so the list reads
      // naturally as "since March 2026", matching the public billing app.
      setInvoices([...items].sort((a, b) => a.year - b.year || a.month - b.month));
      setError(null);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load invoices.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleMarkPaid(id: string) {
    if (!token) return;
    setActionError(null);
    setPendingActionId(id);
    try {
      await markInvoicePaid(token, id);
      await load();
    } catch (err) {
      setActionError(err instanceof ApiClientError ? err.message : "Failed to mark invoice as paid.");
    } finally {
      setPendingActionId(null);
    }
  }

  async function handleDownloadPdf(invoice: Invoice) {
    if (!token) return;
    setActionError(null);
    setPendingActionId(invoice.id);
    try {
      const blob = await downloadInvoicePdf(token, invoice.id);
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = `invoice-${invoice.year}-${String(invoice.month).padStart(2, "0")}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(objectUrl);
    } catch (err) {
      setActionError(err instanceof ApiClientError ? err.message : "Failed to download invoice PDF.");
    } finally {
      setPendingActionId(null);
    }
  }

  return (
    <div className="flex min-h-screen w-full bg-brand-bg">
      <Sidebar />

      <main className="min-w-0 flex-[999_1_820px] px-9 py-8">
        <h1 className="text-xl font-bold text-brand-primary">Invoices</h1>

        <div className="mt-6">
          {actionError ? (
            <p className="mb-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{actionError}</p>
          ) : null}

          {loading ? (
            <p className="text-sm text-slate-400">Loading…</p>
          ) : error ? (
            <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>
          ) : invoices && invoices.length > 0 ? (
            <div className="overflow-hidden rounded-2xl border border-brand-border bg-white">
              {invoices.map((invoice, idx) => {
                const accent = statusAccent(invoice.status);
                return (
                  <div
                    key={invoice.id}
                    className={`flex items-center gap-3 px-5 py-3.5 ${
                      idx < invoices.length - 1 ? "border-b border-brand-bg" : ""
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
                    {invoice.status === "Unpaid" ? (
                      <button
                        type="button"
                        onClick={() => handleMarkPaid(invoice.id)}
                        disabled={pendingActionId === invoice.id}
                        className="min-h-8 rounded-lg bg-brand-primary px-3.5 text-xs font-semibold text-white transition-colors hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {pendingActionId === invoice.id ? "Marking…" : "Mark paid"}
                      </button>
                    ) : (
                      <span className="w-[86px]" />
                    )}
                    <button
                      type="button"
                      onClick={() => handleDownloadPdf(invoice)}
                      disabled={pendingActionId === invoice.id}
                      className="flex min-h-8 items-center justify-center rounded-lg border border-brand-border px-2.5 text-brand-text-muted transition-colors hover:bg-brand-bg disabled:cursor-not-allowed disabled:opacity-60"
                      aria-label={`Download PDF for ${formatPeriod(invoice.year, invoice.month)}`}
                    >
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                        <path d="M12 3v12m0 0l4-4m-4 4l-4-4M3 17v2a2 2 0 002 2h14a2 2 0 002-2v-2" />
                      </svg>
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-slate-400">No invoices yet.</p>
          )}
        </div>
      </main>
    </div>
  );
}
