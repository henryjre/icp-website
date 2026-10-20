import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { useAuth } from "../lib/authContext";
import { ApiClientError, fetchSiteAccessStatus, setSiteAccess } from "../lib/api";

const BLOCK_CONFIRM_PHRASE = "block the live site";

export default function SiteAccess() {
  const { token, logout } = useAuth();
  const [on, setOn] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Confirmation dialog state. `pendingAction` is null when the dialog is
  // closed. Blocking the live site requires typing an exact phrase (the
  // highest-stakes direction); restoring access requires an explicit
  // click-through confirm. Neither can be triggered by a single click on
  // the main toggle button.
  const [pendingAction, setPendingAction] = useState<"block" | "unblock" | null>(null);
  const [confirmText, setConfirmText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  async function load() {
    if (!token) return;
    try {
      const status = await fetchSiteAccessStatus(token);
      setOn(status.on);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof ApiClientError ? err.message : "Failed to load site access status.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  function openDialog(action: "block" | "unblock") {
    setPendingAction(action);
    setConfirmText("");
    setActionError(null);
    setSuccessMessage(null);
  }

  function closeDialog() {
    setPendingAction(null);
    setConfirmText("");
    setActionError(null);
  }

  async function handleConfirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || !pendingAction) return;

    if (pendingAction === "block" && confirmText.trim() !== BLOCK_CONFIRM_PHRASE) {
      setActionError(`Type "${BLOCK_CONFIRM_PHRASE}" exactly to confirm.`);
      return;
    }

    setSubmitting(true);
    setActionError(null);
    try {
      const nextOn = pendingAction === "block";
      const status = await setSiteAccess(token, nextOn);
      setOn(status.on);
      setSuccessMessage(
        status.on
          ? "Production site access is now BLOCKED. icpfnetengineering.com is unreachable to visitors."
          : "Production site access has been RESTORED. icpfnetengineering.com is reachable again.",
      );
      setPendingAction(null);
      setConfirmText("");
    } catch (err) {
      setActionError(err instanceof ApiClientError ? err.message : "Failed to update site access.");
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
            <p className="text-sm text-slate-500">Site access</p>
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
              <Link to="/invoices" className="hover:text-slate-900">
                Invoices
              </Link>
              <Link to="/audit-log" className="hover:text-slate-900">
                Audit Log
              </Link>
              <Link to="/site-access" className="text-slate-900">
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

      <main className="mx-auto max-w-4xl px-6 py-10 space-y-6">
        <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          This controls whether <strong>icpfnetengineering.com</strong>, the live production site, is reachable by
          anyone. Blocking it takes the real site down for all visitors immediately.
        </p>

        {successMessage ? (
          <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
            {successMessage}
          </p>
        ) : null}

        <section>
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-slate-500">Current status</h2>
          {loading ? (
            <p className="text-slate-500">Loading…</p>
          ) : loadError ? (
            <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{loadError}</p>
          ) : on !== null ? (
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center gap-3">
                <span
                  className={`inline-flex items-center rounded-full px-3 py-1 text-sm font-semibold ${
                    on ? "bg-red-100 text-red-800" : "bg-emerald-100 text-emerald-800"
                  }`}
                >
                  {on ? "BLOCKED" : "ACTIVE"}
                </span>
                <p className="text-sm text-slate-600">
                  {on
                    ? "The production kill switch is engaged. Visitors cannot reach the live site."
                    : "The production site is reachable by visitors as normal."}
                </p>
              </div>

              <div className="mt-5">
                {on ? (
                  <button
                    type="button"
                    onClick={() => openDialog("unblock")}
                    className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-emerald-500"
                  >
                    Restore site access…
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => openDialog("block")}
                    className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-red-500"
                  >
                    Block site access…
                  </button>
                )}
              </div>
            </div>
          ) : null}
        </section>

        {pendingAction ? (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 px-4"
          >
            <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
              {pendingAction === "block" ? (
                <>
                  <h3 className="text-lg font-semibold text-slate-900">Block production site access</h3>
                  <p className="mt-2 text-sm text-slate-600">
                    This will immediately make <strong>icpfnetengineering.com</strong> unreachable to every visitor.
                    This is not reversible by accident — you will need to come back here to restore access.
                  </p>
                  <form onSubmit={handleConfirm} className="mt-4 space-y-3">
                    <label className="block text-sm font-medium text-slate-700" htmlFor="confirmText">
                      Type <span className="font-mono text-red-700">{BLOCK_CONFIRM_PHRASE}</span> to confirm
                    </label>
                    <input
                      id="confirmText"
                      type="text"
                      autoFocus
                      value={confirmText}
                      onChange={(event) => setConfirmText(event.target.value)}
                      placeholder={BLOCK_CONFIRM_PHRASE}
                      className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500"
                    />
                    {actionError ? <p className="text-sm text-red-700">{actionError}</p> : null}
                    <div className="flex justify-end gap-3 pt-2">
                      <button
                        type="button"
                        onClick={closeDialog}
                        className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={submitting || confirmText.trim() !== BLOCK_CONFIRM_PHRASE}
                        className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {submitting ? "Blocking…" : "Yes, block the live site"}
                      </button>
                    </div>
                  </form>
                </>
              ) : (
                <>
                  <h3 className="text-lg font-semibold text-slate-900">Restore production site access</h3>
                  <p className="mt-2 text-sm text-slate-600">
                    This will make <strong>icpfnetengineering.com</strong> reachable to visitors again.
                  </p>
                  <form onSubmit={handleConfirm} className="mt-4 space-y-3">
                    {actionError ? <p className="text-sm text-red-700">{actionError}</p> : null}
                    <div className="flex justify-end gap-3 pt-2">
                      <button
                        type="button"
                        onClick={closeDialog}
                        className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={submitting}
                        className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {submitting ? "Restoring…" : "Yes, restore access"}
                      </button>
                    </div>
                  </form>
                </>
              )}
            </div>
          </div>
        ) : null}
      </main>
    </div>
  );
}
