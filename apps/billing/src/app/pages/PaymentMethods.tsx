import { useEffect, useState } from "react";
import { ApiClientError, fetchBillingOverview, type PaymentMethod } from "../lib/api";
import { Sidebar } from "../components/Sidebar";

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

function PaymentMethodCard({ method }: { method: PaymentMethod }) {
  const meta = METHOD_META[method.type];
  const isQr = method.type === "QRPh";

  return (
    <div className="flex flex-col gap-3.5 rounded-2xl border border-brand-border bg-white p-6">
      <div className="flex items-center gap-2.5">
        <div
          className="flex h-[34px] w-[34px] items-center justify-center rounded-[9px]"
          style={{ backgroundColor: meta.bg }}
        >
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke={meta.fg} strokeWidth={2}>
            {meta.path}
          </svg>
        </div>
        <div className="text-sm font-bold text-brand-primary">{method.label}</div>
      </div>

      {method.imageUrl ? (
        <img
          src={method.imageUrl}
          alt={`${method.label} QR code`}
          className="h-40 w-40 self-center rounded-xl border border-brand-bg object-contain"
        />
      ) : null}

      {method.details ? (
        <p
          className={`tabular-nums-money whitespace-pre-line text-[13px] leading-relaxed ${
            isQr ? "text-center text-[11px] text-slate-400" : "font-semibold text-brand-primary"
          }`}
        >
          {method.details}
        </p>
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
    <div className="flex min-h-screen w-full bg-brand-bg">
      <Sidebar />

      <main className="min-w-0 flex-[999_1_820px] px-9 py-8">
        <h1 className="text-xl font-bold text-brand-primary">Payment methods</h1>

        <div className="mt-6">
          {loading ? (
            <p className="text-sm text-slate-400">Loading…</p>
          ) : error ? (
            <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>
          ) : methods && methods.length > 0 ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {methods.map((method) => (
                <PaymentMethodCard key={method.id} method={method} />
              ))}
            </div>
          ) : (
            <p className="text-sm text-slate-400">No payment methods configured yet.</p>
          )}
        </div>
      </main>
    </div>
  );
}
