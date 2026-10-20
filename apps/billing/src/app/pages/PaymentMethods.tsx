import { useEffect, useState } from "react";
import { Link } from "react-router";
import { ApiClientError, fetchBillingOverview, type PaymentMethod } from "../lib/api";

function PaymentMethodCard({ method }: { method: PaymentMethod }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{method.type}</p>
      <p className="mt-1 text-lg font-semibold text-slate-900">{method.label}</p>
      <p className="mt-1 whitespace-pre-line text-sm text-slate-500">{method.details}</p>
      {method.imageUrl ? (
        <img
          src={method.imageUrl}
          alt={`${method.label} QR code`}
          className="mt-4 h-48 w-48 rounded-lg border border-slate-100 object-contain"
        />
      ) : null}
    </div>
  );
}

export default function PaymentMethods() {
  const [methods, setMethods] = useState<PaymentMethod[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const overview = await fetchBillingOverview();
        if (cancelled) return;
        setMethods([...overview.paymentMethods].sort((a, b) => a.sortOrder - b.sortOrder));
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof ApiClientError ? err.message : "Failed to load payment methods.");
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
          <p className="text-sm text-slate-500">Payment Methods</p>
          <nav className="mt-3 flex gap-4 text-sm font-medium text-slate-500">
            <Link to="/" className="hover:text-slate-900">
              Overview
            </Link>
            <Link to="/invoices" className="hover:text-slate-900">
              Invoices
            </Link>
            <Link to="/payment-methods" className="text-slate-900">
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
        ) : methods && methods.length > 0 ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {methods.map((method) => (
              <PaymentMethodCard key={method.id} method={method} />
            ))}
          </div>
        ) : (
          <p className="text-slate-500">No payment methods configured yet.</p>
        )}
      </main>
    </div>
  );
}
