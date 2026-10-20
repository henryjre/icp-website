import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import {
  ApiClientError,
  createHitPayPaymentRequest,
  fetchBillingOverview,
  fetchInvoices,
  type BillingOverview,
  type HitPayMethod,
  type Invoice,
} from "../lib/api";
import { Sidebar } from "../components/Sidebar";
import { formatCents, formatPeriod } from "./Overview";

// Client-side fee preview only — NOT authoritative. These rates mirror
// apps/server/src/modules/billing/hitpayConstants.ts's HITPAY_FEE_TABLE
// exactly (duplicated here deliberately rather than shared across a new
// package, per Task 7's brief) so this page can show a number before the
// user commits to redirecting to HitPay. The server recalculates the real
// fee independently when the payment request is actually created in
// POST /api/billing/pay/create, and that server-side figure is what's
// actually charged — if these two ever drift, the server wins silently
// and this preview is just slightly stale, never incorrect money handling.
const FEE_PREVIEW_TABLE: Record<HitPayMethod, { percent: number; flatCents: number; minimumFlat: boolean }> = {
  card: { percent: 0.03, flatCents: 1500, minimumFlat: false }, // 3% + ₱15
  gcash: { percent: 0.023, flatCents: 0, minimumFlat: false }, // 2.3%, no flat component
  qrph: { percent: 0.01, flatCents: 2000, minimumFlat: true }, // 1% or ₱20, whichever is higher
  instapay: { percent: 0.015, flatCents: 3500, minimumFlat: true }, // 1.5% or ₱35, whichever is higher
};

function estimateFeeCents(method: HitPayMethod, amountCents: number): number {
  const { percent, flatCents, minimumFlat } = FEE_PREVIEW_TABLE[method];
  const percentFee = Math.round(amountCents * percent);
  return minimumFlat ? Math.max(percentFee, flatCents) : percentFee + flatCents;
}

const METHOD_META: Record<HitPayMethod, { bg: string; fg: string; label: string; path: JSX.Element }> = {
  card: {
    bg: "#e8edfc",
    fg: "#1a237e",
    label: "Card",
    path: (
      <>
        <rect x="2" y="6" width="20" height="14" rx="2" />
        <path d="M2 10h20" />
      </>
    ),
  },
  gcash: {
    bg: "#e8f6e0",
    fg: "#59aa38",
    label: "GCash",
    path: (
      <>
        <rect x="2" y="6" width="20" height="14" rx="2" />
        <circle cx="17" cy="13" r="2" />
      </>
    ),
  },
  qrph: {
    bg: "#d6f0fb",
    fg: "#29aae2",
    label: "QRPh",
    path: (
      <>
        <rect x="4" y="4" width="16" height="16" rx="2" />
        <path d="M9 9h.01M15 9h.01M9 15h.01M15 15h.01" />
      </>
    ),
  },
  instapay: {
    bg: "#fbe9d6",
    fg: "#c97a1a",
    label: "InstaPay",
    path: (
      <>
        <rect x="3" y="7" width="18" height="12" rx="1" />
        <path d="M3 10h18M7 15h4" />
      </>
    ),
  },
};

const METHOD_ORDER: HitPayMethod[] = ["card", "gcash", "qrph", "instapay"];

type RedirectState = "success" | "failure" | "pending" | null;

// HitPay's redirect-back query params aren't pinned down with certainty from
// this task alone, so this reads defensively: look for a few conventional
// shapes (status=completed/failed/..., a reference/payment_request_id we
// recognize) and fall back to a neutral "checking" state rather than
// guessing a param name and silently failing to detect anything.
function readRedirectState(params: URLSearchParams): RedirectState {
  const paymentRequestId = params.get("payment_request_id") ?? params.get("reference");
  if (!paymentRequestId) return null;

  const status = (params.get("status") ?? params.get("payment_status") ?? "").toLowerCase();

  if (["completed", "succeeded", "success", "paid"].includes(status)) return "success";
  if (["failed", "cancelled", "canceled", "error"].includes(status)) return "failure";
  if (["pending", "in_progress", "processing"].includes(status)) return "pending";

  // We know an attempt happened (we have the reference) but can't tell the
  // outcome from the params present — neutral state, not a guess.
  return "pending";
}

function RedirectBanner({ state, onDismiss }: { state: RedirectState; onDismiss: () => void }) {
  if (!state) return null;

  const copy: Record<Exclude<RedirectState, null>, { bg: string; border: string; text: string; title: string; body: string }> = {
    success: {
      bg: "bg-green-50",
      border: "border-green-300/50",
      text: "text-green-900",
      title: "Payment received",
      body: "Thanks — we've received your payment attempt. Your balance will update here shortly once it's fully confirmed.",
    },
    failure: {
      bg: "bg-red-50",
      border: "border-red-300/50",
      text: "text-red-900",
      title: "Payment not completed",
      body: "It looks like that attempt didn't go through — you weren't charged. You can try again below.",
    },
    pending: {
      bg: "bg-amber-50",
      border: "border-amber-300/40",
      text: "text-amber-900",
      title: "Checking your payment",
      body: "We're confirming the status of your payment attempt. If it succeeded, your balance will update here shortly.",
    },
  };

  const c = copy[state];

  return (
    <div className={`flex items-start justify-between gap-3 rounded-xl border px-5 py-4 ${c.bg} ${c.border}`}>
      <p className={`text-[13px] leading-relaxed ${c.text}`}>
        <span className="font-bold">{c.title}.</span> {c.body}
      </p>
      <button
        type="button"
        onClick={onDismiss}
        className={`shrink-0 text-xs font-semibold ${c.text} opacity-70 hover:opacity-100`}
      >
        Dismiss
      </button>
    </div>
  );
}

export default function Pay() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [overview, setOverview] = useState<BillingOverview | null>(null);
  const [unpaidInvoices, setUnpaidInvoices] = useState<Invoice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedMethod, setSelectedMethod] = useState<HitPayMethod | null>(null);
  const [redirecting, setRedirecting] = useState(false);
  const [redirectError, setRedirectError] = useState<string | null>(null);

  const redirectState = useMemo(() => readRedirectState(searchParams), [searchParams]);
  const [dismissedRedirect, setDismissedRedirect] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const [overviewData, invoicesData] = await Promise.all([fetchBillingOverview(), fetchInvoices()]);
        if (cancelled) return;
        setOverview(overviewData);
        const unpaid = invoicesData
          .filter((i) => i.status === "Unpaid")
          .sort((a, b) => a.year - b.year || a.month - b.month);
        setUnpaidInvoices(unpaid);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof ApiClientError ? err.message : "Failed to load payment details.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, []);

  const visibleInvoices = unpaidInvoices?.slice(0, 2) ?? [];
  const remainingCount = (unpaidInvoices?.length ?? 0) - visibleInvoices.length;
  const remainingCents = unpaidInvoices
    ? unpaidInvoices.slice(2).reduce((sum, inv) => sum + inv.amountCents, 0)
    : 0;

  const outstandingCents = overview?.outstandingBalanceCents ?? 0;
  const feeCents = selectedMethod ? estimateFeeCents(selectedMethod, outstandingCents) : 0;
  const totalCents = outstandingCents + feeCents;

  async function handleContinue() {
    if (!selectedMethod) return;
    setRedirectError(null);
    setRedirecting(true);
    try {
      const { checkoutUrl } = await createHitPayPaymentRequest(selectedMethod);
      window.location.href = checkoutUrl;
    } catch (err) {
      setRedirectError(
        err instanceof ApiClientError ? err.message : "Failed to start payment. Please try again.",
      );
      setRedirecting(false);
    }
  }

  function dismissRedirectBanner() {
    setDismissedRedirect(true);
    const next = new URLSearchParams(searchParams);
    next.delete("payment_request_id");
    next.delete("reference");
    next.delete("status");
    next.delete("payment_status");
    setSearchParams(next, { replace: true });
  }

  return (
    <div className="flex min-h-screen w-full bg-brand-bg">
      <Sidebar />

      <main className="min-w-0 max-w-[760px] flex-[999_1_820px] px-9 py-8">
        <Link
          to="/"
          className="flex w-fit items-center gap-1.5 text-xs font-semibold text-brand-text-muted transition-colors hover:text-brand-primary"
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
            <path d="M15 18l-6-6 6-6" />
          </svg>
          Back to overview
        </Link>
        <h1 className="mt-1.5 text-xl font-bold text-brand-primary">Pay your balance</h1>

        {loading ? (
          <p className="mt-6 text-sm text-slate-400">Loading…</p>
        ) : error ? (
          <p className="mt-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>
        ) : overview ? (
          <div className="mt-6 flex flex-col gap-6">
            {!dismissedRedirect && redirectState ? (
              <RedirectBanner state={redirectState} onDismiss={dismissRedirectBanner} />
            ) : null}

            {/* Amount banner with itemized breakdown */}
            <div className="flex flex-col gap-3.5 rounded-2xl bg-brand-primary px-6 py-5 animate-[riseIn_0.5s_cubic-bezier(0.25,0.46,0.45,0.94)_both]">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <span className="text-xs font-semibold text-indigo-200">You&apos;re paying</span>
                <span className="tabular-nums-money text-[28px] font-bold text-white">
                  {formatCents(outstandingCents)}
                </span>
              </div>
              {unpaidInvoices && unpaidInvoices.length > 0 ? (
                <>
                  <div className="h-px bg-white/10" />
                  <div className="flex flex-col gap-1.5">
                    {visibleInvoices.map((invoice) => (
                      <div key={invoice.id} className="flex items-center justify-between text-xs text-indigo-100">
                        <span>{formatPeriod(invoice.year, invoice.month)}</span>
                        <span className="tabular-nums-money">{formatCents(invoice.amountCents)}</span>
                      </div>
                    ))}
                    {remainingCount > 0 ? (
                      <div className="flex items-center justify-between text-xs text-indigo-200">
                        <span>
                          + {remainingCount} more unpaid invoice{remainingCount === 1 ? "" : "s"}
                        </span>
                        <span className="tabular-nums-money">{formatCents(remainingCents)}</span>
                      </div>
                    ) : null}
                  </div>
                </>
              ) : null}
            </div>

            {outstandingCents === 0 ? (
              <p className="rounded-xl border border-brand-border bg-white px-5 py-4 text-[13px] text-brand-text-muted">
                You&apos;re all paid up — there&apos;s nothing outstanding right now.
              </p>
            ) : (
              <>
                {/* Step 1: choose method */}
                <div className="flex flex-col gap-3.5 animate-[riseIn_0.5s_cubic-bezier(0.25,0.46,0.45,0.94)_0.08s_both]">
                  <div className="flex items-baseline gap-2.5">
                    <span className="tabular-nums-money flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-sky-100 text-xs font-bold text-brand-secondary">
                      1
                    </span>
                    <span className="text-sm font-bold text-brand-primary">Choose how to pay</span>
                  </div>

                  <div className="ml-8 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {METHOD_ORDER.map((method) => {
                      const meta = METHOD_META[method];
                      const selected = method === selectedMethod;
                      return (
                        <button
                          key={method}
                          type="button"
                          onClick={() => setSelectedMethod(method)}
                          className={`flex items-center gap-2.5 rounded-xl border-[1.5px] bg-white p-3.5 text-left transition-colors ${
                            selected ? "border-brand-primary bg-brand-bg" : "border-brand-border hover:border-brand-secondary"
                          }`}
                        >
                          <span
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md"
                            style={{ backgroundColor: meta.bg }}
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={meta.fg} strokeWidth={2}>
                              {meta.path}
                            </svg>
                          </span>
                          <span
                            className={`text-[13px] font-semibold ${selected ? "text-brand-primary" : "text-brand-text-muted"}`}
                          >
                            {meta.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Step 2: fee preview + confirm */}
                {selectedMethod ? (
                  <div className="flex flex-col gap-3.5 animate-[riseIn_0.5s_cubic-bezier(0.25,0.46,0.45,0.94)_both]">
                    <div className="flex items-baseline gap-2.5">
                      <span className="tabular-nums-money flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-green-100 text-xs font-bold text-brand-accent-strong">
                        2
                      </span>
                      <span className="text-sm font-bold text-brand-primary">Review &amp; pay</span>
                    </div>

                    <div className="ml-8 flex flex-col gap-3.5 rounded-2xl border border-brand-border bg-white px-6 py-5">
                      <div className="flex items-center justify-between text-[13px]">
                        <span className="text-brand-text-muted">Outstanding balance</span>
                        <span className="tabular-nums-money font-semibold text-brand-primary">
                          {formatCents(outstandingCents)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[13px]">
                        <span className="text-brand-text-muted">Processing fee ({METHOD_META[selectedMethod].label}, estimated)</span>
                        <span className="tabular-nums-money font-semibold text-brand-primary">
                          {formatCents(feeCents)}
                        </span>
                      </div>
                      <div className="h-px bg-brand-bg" />
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-bold text-brand-primary">Total charged on HitPay</span>
                        <span className="tabular-nums-money text-lg font-bold text-brand-primary">
                          {formatCents(totalCents)}
                        </span>
                      </div>
                      <p className="text-[11px] leading-relaxed text-slate-400">
                        This fee is an estimate shown for your convenience — HitPay calculates the exact amount
                        charged when your payment request is created, which may differ very slightly from this
                        preview.
                      </p>

                      {redirectError ? (
                        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700">
                          {redirectError}
                        </p>
                      ) : null}

                      <button
                        type="button"
                        onClick={handleContinue}
                        disabled={redirecting}
                        className="mt-1 inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-brand-gold font-bold text-brand-primary transition-colors hover:bg-brand-gold-hover active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60 sm:w-fit sm:px-8"
                      >
                        {redirecting ? "Redirecting…" : "Continue to payment"}
                      </button>
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </div>
        ) : null}
      </main>
    </div>
  );
}
