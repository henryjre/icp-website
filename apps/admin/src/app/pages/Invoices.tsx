import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "../lib/authContext";
import { Sidebar } from "../components/Sidebar";
import { ApiClientError, downloadInvoicePdf, fetchInvoices, markInvoicePaid, type Invoice } from "../lib/api";
import { formatCents } from "./Overview";

// Mirrors the confirm-dialog pattern established in SiteAccess.tsx: this is
// a rarely-used, deliberately-hard-to-trigger recovery action (HitPay
// confirmed payment but the webhook didn't arrive), not a routine admin
// action now that HitPay webhooks confirm payment automatically. A single
// bare click must not be able to fire it.
const RECONCILE_CONFIRM_PHRASE = "mark paid manually";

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

  // Reconcile-manually confirm dialog state. `reconcileInvoice` is null
  // when the dialog is closed. Requires typing an exact phrase before the
  // submit button even becomes clickable — same mechanism as SiteAccess's
  // "block site access" dialog, since this is comparably high-stakes (an
  // irreversible, manual override of the normal HitPay-webhook flow).
  const [reconcileInvoice, setReconcileInvoice] = useState<Invoice | null>(null);
  const [reconcileConfirmText, setReconcileConfirmText] = useState("");
  const [reconcileSubmitting, setReconcileSubmitting] = useState(false);
  const [reconcileError, setReconcileError] = useState<string | null>(null);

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

  function openReconcileDialog(invoice: Invoice) {
    setReconcileInvoice(invoice);
    setReconcileConfirmText("");
    setReconcileError(null);
  }

  function closeReconcileDialog() {
    setReconcileInvoice(null);
    setReconcileConfirmText("");
    setReconcileError(null);
  }

  async function handleReconcileConfirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || !reconcileInvoice) return;

    if (reconcileConfirmText.trim() !== RECONCILE_CONFIRM_PHRASE) {
      setReconcileError(`Type "${RECONCILE_CONFIRM_PHRASE}" exactly to confirm.`);
      return;
    }

    setReconcileSubmitting(true);
    setReconcileError(null);
    setActionError(null);
    try {
      await markInvoicePaid(token, reconcileInvoice.id);
      await load();
      setReconcileInvoice(null);
      setReconcileConfirmText("");
    } catch (err) {
      setReconcileError(err instanceof ApiClientError ? err.message : "Failed to mark invoice as paid.");
    } finally {
      setReconcileSubmitting(false);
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
                        onClick={() => openReconcileDialog(invoice)}
                        disabled={pendingActionId === invoice.id}
                        className="min-h-8 rounded-lg border border-brand-border px-3 text-[11px] font-semibold text-brand-text-muted transition-colors hover:bg-brand-bg disabled:cursor-not-allowed disabled:opacity-60"
                        title="Only use this if HitPay confirmed payment but it isn't reflected here"
                      >
                        Payment not reflecting?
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

      {reconcileInvoice ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-brand-primary/40 px-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-7">
            <h3 className="text-base font-bold text-brand-primary">Reconcile invoice manually</h3>
            <p className="mt-2 text-[13px] leading-relaxed text-brand-text-muted">
              This marks the <strong>{formatPeriod(reconcileInvoice.year, reconcileInvoice.month)}</strong> invoice
              as paid directly, bypassing HitPay's webhook confirmation. Only do this if HitPay has already
              confirmed the payment (e.g. in the HitPay dashboard) but it hasn't appeared here — the webhook may
              have failed to arrive. This is not the normal way invoices get marked paid.
            </p>
            <form onSubmit={handleReconcileConfirm} className="mt-4 space-y-3">
              <label className="block text-xs font-semibold text-brand-text-muted" htmlFor="reconcileConfirmText">
                Type <span className="font-mono text-red-700">{RECONCILE_CONFIRM_PHRASE}</span> to confirm
              </label>
              <input
                id="reconcileConfirmText"
                type="text"
                autoFocus
                value={reconcileConfirmText}
                onChange={(event) => setReconcileConfirmText(event.target.value)}
                placeholder={RECONCILE_CONFIRM_PHRASE}
                className="block w-full rounded-lg border border-brand-border px-3 py-2 text-sm text-brand-primary focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/20"
              />
              {reconcileError ? <p className="text-sm text-red-700">{reconcileError}</p> : null}
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={closeReconcileDialog}
                  className="min-h-9 rounded-lg border border-brand-border px-4 text-sm font-semibold text-brand-text-muted transition-colors hover:bg-brand-bg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={reconcileSubmitting || reconcileConfirmText.trim() !== RECONCILE_CONFIRM_PHRASE}
                  className="min-h-9 rounded-lg bg-red-600 px-4 text-sm font-bold text-white transition-colors hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {reconcileSubmitting ? "Marking…" : "Yes, mark as paid"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
