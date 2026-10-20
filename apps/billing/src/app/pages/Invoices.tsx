import { useEffect, useState } from "react";
import { ApiClientError, downloadInvoicePdf, fetchInvoices, type Invoice } from "../lib/api";
import { Sidebar } from "../components/Sidebar";
import { formatCents, formatPeriod } from "./Overview";

function statusAccent(status: Invoice["status"]) {
  return status === "Paid"
    ? { bar: "#6cc24a", dot: "#6cc24a", text: "#59aa38", bg: "#e8f6e0", label: "Paid" }
    : { bar: "#d4183d", dot: "#d4183d", text: "#d4183d", bg: "#fbe6ea", label: "Unpaid" };
}

export default function Invoices() {
  const [invoices, setInvoices] = useState<Invoice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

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

  async function handleDownload(invoice: Invoice) {
    setDownloadError(null);
    setDownloadingId(invoice.id);
    try {
      const blob = await downloadInvoicePdf(invoice.id);
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = `invoice-${invoice.year}-${String(invoice.month).padStart(2, "0")}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(objectUrl);
    } catch (err) {
      setDownloadError(err instanceof ApiClientError ? err.message : "Failed to download invoice.");
    } finally {
      setDownloadingId(null);
    }
  }

  const unpaidCount = invoices?.filter((i) => i.status === "Unpaid").length ?? 0;

  return (
    <div className="flex min-h-screen w-full bg-brand-bg">
      <Sidebar />

      <main className="min-w-0 flex-[999_1_820px] px-9 py-8">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-bold text-brand-primary">Invoices</h1>
          {invoices ? (
            <span className="text-xs text-brand-text-muted">
              {invoices.length} total{unpaidCount > 0 ? ` · ${unpaidCount} unpaid` : ""}
            </span>
          ) : null}
        </div>

        <div className="mt-6">
          {downloadError ? (
            <p className="mb-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              {downloadError}
            </p>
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
                    className={`flex items-center gap-3.5 px-6 py-4 ${
                      idx < invoices.length - 1 ? "border-b border-brand-bg" : ""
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
                    <button
                      type="button"
                      onClick={() => handleDownload(invoice)}
                      disabled={downloadingId === invoice.id}
                      className="flex min-h-8 min-w-8 items-center justify-center rounded-lg border border-brand-border text-brand-text-muted transition-colors hover:bg-brand-bg disabled:cursor-not-allowed disabled:opacity-60"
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
