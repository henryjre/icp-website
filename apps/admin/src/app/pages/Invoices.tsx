import { useEffect, useState } from "react";
import { Link } from "react-router";
import { useAuth } from "../lib/authContext";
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

function StatusBadge({ status }: { status: Invoice["status"] }) {
  const isPaid = status === "Paid";
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
        isPaid ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
      }`}
    >
      {status}
    </span>
  );
}

export default function Invoices() {
  const { token, logout } = useAuth();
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
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-start justify-between px-6 py-6">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">ICP-FNET Engineering Admin</h1>
            <p className="text-sm text-slate-500">Invoices</p>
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
              <Link to="/invoices" className="text-slate-900">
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
        {actionError ? (
          <p className="mb-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{actionError}</p>
        ) : null}

        {loading ? (
          <p className="text-slate-500">Loading…</p>
        ) : error ? (
          <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>
        ) : invoices && invoices.length > 0 ? (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <ul className="divide-y divide-slate-100">
              {invoices.map((invoice) => (
                <li key={invoice.id} className="flex items-center justify-between gap-4 px-5 py-4">
                  <div>
                    <p className="text-sm font-medium text-slate-900">
                      {formatPeriod(invoice.year, invoice.month)}
                    </p>
                    <p className="mt-0.5 text-sm text-slate-400">{formatCents(invoice.amountCents)}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <StatusBadge status={invoice.status} />
                    {invoice.status === "Unpaid" ? (
                      <button
                        type="button"
                        onClick={() => handleMarkPaid(invoice.id)}
                        disabled={pendingActionId === invoice.id}
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {pendingActionId === invoice.id ? "Marking…" : "Mark as Paid"}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => handleDownloadPdf(invoice)}
                      disabled={pendingActionId === invoice.id}
                      className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      Download PDF
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-slate-500">No invoices yet.</p>
        )}
      </main>
    </div>
  );
}
