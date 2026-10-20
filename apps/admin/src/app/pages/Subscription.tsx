import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "../lib/authContext";
import { Sidebar } from "../components/Sidebar";
import { ApiClientError, fetchSubscription, updateSubscription } from "../lib/api";
import { formatCents } from "./Overview";

export default function Subscription() {
  const { token } = useAuth();
  const [amountCents, setAmountCents] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [amountInput, setAmountInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  async function load() {
    if (!token) return;
    try {
      const subscription = await fetchSubscription(token);
      setAmountCents(subscription.amountCents);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof ApiClientError ? err.message : "Failed to load subscription.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;

    setFormError(null);
    setSuccessMessage(null);

    const pesos = Number.parseFloat(amountInput);
    if (Number.isNaN(pesos) || pesos <= 0) {
      setFormError("Enter a valid positive amount.");
      return;
    }

    const newAmountCents = Math.round(pesos * 100);

    setSubmitting(true);
    try {
      const updated = await updateSubscription(token, newAmountCents);
      setAmountCents(updated.amountCents);
      setAmountInput("");
      setSuccessMessage(
        `New amount of ${formatCents(updated.amountCents)} saved. It will take effect starting next billing cycle — invoices already generated for the current cycle are unaffected.`,
      );
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : "Failed to update subscription amount.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen w-full bg-brand-bg">
      <Sidebar />

      <main className="min-w-0 flex-[999_1_820px] px-9 py-8 space-y-7">
        <h1 className="text-xl font-bold text-brand-primary">Subscription</h1>

        <section>
          <h2 className="mb-3 text-[13px] font-bold text-brand-primary">Current amount</h2>
          {loading ? (
            <p className="text-sm text-slate-400">Loading…</p>
          ) : loadError ? (
            <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{loadError}</p>
          ) : amountCents !== null ? (
            <div className="rounded-2xl border border-brand-border border-l-[3px] bg-white p-6" style={{ borderLeftColor: "#29aae2" }}>
              <p className="text-xs font-semibold text-brand-text-muted">Monthly subscription amount</p>
              <p className="tabular-nums-money mt-1.5 text-2xl font-bold text-brand-primary">{formatCents(amountCents)}</p>
            </div>
          ) : null}
        </section>

        <section>
          <h2 className="mb-3 text-[13px] font-bold text-brand-primary">Change amount</h2>
          <div className="rounded-2xl border border-brand-border bg-white p-6">
            <p className="mb-4 rounded-xl border border-amber-300/40 bg-amber-50 p-4 text-[13px] leading-relaxed text-amber-900">
              Changing the subscription amount does not affect the current billing cycle or any invoice already
              generated. The new amount takes effect starting with the <strong>next</strong> billing cycle only.
            </p>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-brand-text-muted" htmlFor="newAmount">
                  New monthly amount (PHP)
                </label>
                <input
                  id="newAmount"
                  type="number"
                  step="0.01"
                  min="0"
                  value={amountInput}
                  onChange={(event) => setAmountInput(event.target.value)}
                  placeholder="e.g. 2500.00"
                  className="mt-1 block w-full rounded-lg border border-brand-border bg-brand-bg px-3 py-2 text-sm text-brand-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/20"
                />
              </div>

              {formError ? (
                <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{formError}</p>
              ) : null}
              {successMessage ? (
                <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
                  {successMessage}
                </p>
              ) : null}

              <button
                type="submit"
                disabled={submitting}
                className="min-h-10 rounded-lg bg-brand-primary px-4 text-sm font-bold text-white transition-colors hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? "Saving…" : "Save new amount"}
              </button>
            </form>
          </div>
        </section>
      </main>
    </div>
  );
}
