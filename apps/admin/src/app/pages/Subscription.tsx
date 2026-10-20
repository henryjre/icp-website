import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { useAuth } from "../lib/authContext";
import { ApiClientError, fetchSubscription, updateSubscription } from "../lib/api";
import { formatCents } from "./Overview";

export default function Subscription() {
  const { token, logout } = useAuth();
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
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-start justify-between px-6 py-6">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">ICP-FNET Engineering Admin</h1>
            <p className="text-sm text-slate-500">Subscription</p>
            <nav className="mt-3 flex gap-4 text-sm font-medium text-slate-500">
              <Link to="/" className="hover:text-slate-900">
                Overview
              </Link>
              <Link to="/payment-methods" className="hover:text-slate-900">
                Payment Methods
              </Link>
              <Link to="/subscription" className="text-slate-900">
                Subscription
              </Link>
              <Link to="/invoices" className="hover:text-slate-900">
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

      <main className="mx-auto max-w-4xl px-6 py-10 space-y-10">
        <section>
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-slate-500">Current amount</h2>
          {loading ? (
            <p className="text-slate-500">Loading…</p>
          ) : loadError ? (
            <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{loadError}</p>
          ) : amountCents !== null ? (
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-sm font-medium text-slate-500">Monthly subscription amount</p>
              <p className="mt-1 text-2xl font-semibold text-slate-900">{formatCents(amountCents)}</p>
            </div>
          ) : null}
        </section>

        <section>
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-slate-500">Change amount</h2>
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              Changing the subscription amount does not affect the current billing cycle or any invoice already
              generated. The new amount takes effect starting with the <strong>next</strong> billing cycle only.
            </p>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700" htmlFor="newAmount">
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
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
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
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-60"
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
