import { useEffect, useState } from "react";
import { Link } from "react-router";
import { ApiClientError, fetchInvoices, type Invoice } from "../lib/api";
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
  const [invoices, setInvoices] = useState<Invoice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const data = await fetchInvoices();
        if (cancelled) return;
        // Server returns newest-first; show oldest-first so the list reads
        // naturally as "since March 2026".
        setInvoices([...data].sort((a, b) => a.year - b.year || a.month - b.month));
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof ApiClientError ? err.message : "Failed to load invoices.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-4xl px-6 py-6">
          <h1 className="text-xl font-semibold text-slate-900">ICP-FNET Engineering Billing</h1>
          <p className="text-sm text-slate-500">Invoices</p>
          <nav className="mt-3 flex gap-4 text-sm font-medium text-slate-500">
            <Link to="/" className="hover:text-slate-900">
              Overview
            </Link>
            <Link to="/invoices" className="text-slate-900">
              Invoices
            </Link>
            <Link to="/payment-methods" className="hover:text-slate-900">
              Payment Methods
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-6 py-10">
        {loading ? (
          <p className="text-slate-500">Loading…</p>
        ) : error ? (
          <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>
        ) : invoices && invoices.length > 0 ? (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <ul className="divide-y divide-slate-100">
              {invoices.map((invoice) => (
                <li key={invoice.id} className="flex items-center justify-between px-5 py-4">
                  <div>
                    <p className="text-sm font-medium text-slate-900">
                      {formatPeriod(invoice.year, invoice.month)}
                    </p>
                    <p className="mt-0.5 text-sm text-slate-400">{formatCents(invoice.amountCents)}</p>
                  </div>
                  <StatusBadge status={invoice.status} />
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
