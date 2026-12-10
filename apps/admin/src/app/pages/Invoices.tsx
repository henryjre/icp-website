import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "../lib/authContext";
import {
  ApiClientError,
  approveSubmission,
  downloadInvoicePdf,
  downloadReceiptPdf,
  fetchInvoices,
  fetchSubmissions,
  recordPayment,
  rejectSubmission,
  type Invoice,
  type InvoicePayment,
  type PaymentSubmission,
} from "../lib/api";
import { saveBlob } from "../lib/download";
import { parsePesos, pesosInput } from "../lib/money";
import { formatCents, formatPeriod } from "./Overview";
import {
  Chip,
  Dialog,
  FIELD,
  FOCUS,
  SECONDARY_BUTTON,
  type Tone,
} from "../components/ui";
import { ReceiptPane } from "../components/ReceiptPane";

const dateTime = new Intl.DateTimeFormat("en-PH", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const shortDate = new Intl.DateTimeFormat("en-PH", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

const invoiceNumber = (invoice: Pick<Invoice, "year" | "month">) =>
  `INV-${invoice.year}-${String(invoice.month).padStart(2, "0")}`;
const issueDate = (year: number) => new Date(year, 4, 0); // April 30

function invoiceState(invoice: Invoice): { tone: Tone; label: string } {
  if (invoice.status === "Paid")
    return {
      tone: "paid",
      label: invoice.paidAt
        ? `Paid ${shortDate.format(new Date(invoice.paidAt))}`
        : "Paid",
    };
  if (invoice.submissions[0]?.status === "Pending")
    return { tone: "review", label: "In review" };
  if (invoice.paidCents > 0) return { tone: "unpaid", label: "Partly paid" };
  return { tone: "unpaid", label: "Unpaid" };
}

function DownloadIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      aria-hidden="true"
    >
      <path d="M12 3v12m0 0 4-4m-4 4-4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
    </svg>
  );
}

function ReceiptThumb({
  submission,
  className,
}: {
  submission: PaymentSubmission;
  className: string;
}) {
  if (submission.receiptMimeType.startsWith("image/")) {
    return (
      <img
        src={submission.receiptUrl}
        alt=""
        className={`${className} object-cover`}
      />
    );
  }
  return (
    <span
      className={`${className} flex flex-col items-center justify-center gap-0.5 text-brand-primary`}
      aria-hidden="true"
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
      >
        <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
        <path d="M14 3v6h6" />
      </svg>
      <span className="text-[9px] font-bold">PDF</span>
    </span>
  );
}

// Quick picks for the usual reasons; the client reads the reason as their next step, so each says what went wrong.
const REJECT_REASONS = [
  "No payment with this reference number arrived.",
  "The amount received doesn't match the invoice.",
  "The receipt is unclear or doesn't show the payment.",
];

/** What confirming this amount does to the invoice, said before the button is pressed. */
function outcome(
  amountCents: number | null,
  balanceCents: number,
): { text: string; warn: boolean } {
  if (amountCents === null)
    return {
      text: "Enter the amount in pesos, like 15000 or 15,000.50.",
      warn: true,
    };
  if (amountCents === balanceCents)
    return { text: "This pays the invoice in full.", warn: false };
  if (amountCents < balanceCents)
    return {
      text: `The invoice stays open with ${formatCents(balanceCents - amountCents)} left to pay.`,
      warn: false,
    };
  return {
    text: `That's ${formatCents(amountCents - balanceCents)} more than is due. The invoice is marked paid; settle the difference with the client.`,
    warn: true,
  };
}

function AmountReceived({
  id,
  value,
  onChange,
  balanceCents,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  balanceCents: number;
}) {
  const result = outcome(parsePesos(value), balanceCents);
  return (
    <div>
      <label
        htmlFor={id}
        className="block text-xs font-semibold text-brand-primary"
      >
        Amount received
      </label>
      <span className="relative block">
        <span
          className="pointer-events-none absolute bottom-0 left-3 top-1.5 flex items-center text-sm font-semibold text-brand-text-muted"
          aria-hidden="true"
        >
          ₱
        </span>
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-describedby={`${id}-outcome`}
          className={`${FIELD} tabular-nums-money pl-7`}
        />
      </span>
      <p
        id={`${id}-outcome`}
        aria-live="polite"
        className={`mt-1.5 text-xs leading-relaxed ${result.warn ? "text-amber-800" : "text-brand-text-muted"}`}
      >
        {result.text}
      </p>
    </div>
  );
}

/** The reviewer pastes the reference into their bank or e-wallet search, so it copies without spaces. */
function CopyReference({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <button
      type="button"
      onClick={() =>
        navigator.clipboard.writeText(value.replace(/\s+/g, "")).then(
          () => setCopied(true),
          () => {},
        )
      }
      className={`${SECONDARY_BUTTON} min-h-8 shrink-0 px-2.5 text-xs`}
    >
      <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
    </button>
  );
}

export default function Invoices() {
  const { token } = useAuth();
  const [invoices, setInvoices] = useState<Invoice[] | null>(null);
  const [pendingSubmissions, setPendingSubmissions] = useState<
    PaymentSubmission[]
  >([]);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const [reviewing, setReviewing] = useState<PaymentSubmission | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [rejectNote, setRejectNote] = useState("");
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const [receivedInput, setReceivedInput] = useState("");

  const [reconcileInvoice, setReconcileInvoice] = useState<Invoice | null>(
    null,
  );
  const [reconcileAmount, setReconcileAmount] = useState("");
  const [reconcileReference, setReconcileReference] = useState("");
  const [reconcileSubmitting, setReconcileSubmitting] = useState(false);
  const [reconcileError, setReconcileError] = useState<string | null>(null);

  async function load() {
    if (!token) return;
    try {
      const [{ items }, submissions] = await Promise.all([
        fetchInvoices(token),
        fetchSubmissions(token),
      ]);
      setInvoices(items); // newest first, as the server sends them
      setPendingSubmissions(
        submissions.items.filter((item) => item.status === "Pending").reverse(),
      );
      setError(null);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to load invoices.",
      );
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  function openReview(submission: PaymentSubmission) {
    setReviewing(submission);
    setRejecting(false);
    setRejectNote("");
    setReviewError(null);
    // Start from what the client says they sent; the reviewer corrects it to what the account shows.
    setReceivedInput(
      pesosInput(submission.amountCents ?? submission.invoice.balanceCents),
    );
  }

  async function handleReview(decision: "approve" | "reject") {
    if (!token || !reviewing) return;
    setReviewSubmitting(true);
    setReviewError(null);
    try {
      if (decision === "approve") {
        const amountCents = parsePesos(receivedInput);
        if (amountCents === null)
          throw new ApiClientError(400, "Enter the amount that arrived.");
        await approveSubmission(token, reviewing.id, amountCents);
      } else await rejectSubmission(token, reviewing.id, rejectNote);
      setReviewing(null);
      await load();
    } catch (err) {
      setReviewError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to save the review.",
      );
    } finally {
      setReviewSubmitting(false);
    }
  }

  function openReconcile(invoice: Invoice) {
    setReconcileInvoice(invoice);
    setReconcileAmount(pesosInput(invoice.balanceCents));
    setReconcileReference("");
    setReconcileError(null);
  }

  function closeReconcile() {
    setReconcileInvoice(null);
    setReconcileError(null);
  }

  async function handleReconcile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || !reconcileInvoice) return;
    const amountCents = parsePesos(reconcileAmount);
    if (amountCents === null) {
      setReconcileError("Enter the amount that arrived.");
      return;
    }
    setReconcileSubmitting(true);
    setReconcileError(null);
    try {
      await recordPayment(
        token,
        reconcileInvoice.id,
        amountCents,
        reconcileReference,
      );
      closeReconcile();
      await load();
    } catch (err) {
      setReconcileError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to record the payment.",
      );
    } finally {
      setReconcileSubmitting(false);
    }
  }

  async function handleDownload(invoice: Invoice) {
    if (!token) return;
    setActionError(null);
    setDownloadingId(invoice.id);
    try {
      saveBlob(
        await downloadInvoicePdf(token, invoice.id),
        `invoice-${invoice.year}-${String(invoice.month).padStart(2, "0")}.pdf`,
      );
    } catch (err) {
      setActionError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to download the invoice PDF.",
      );
    } finally {
      setDownloadingId(null);
    }
  }

  async function handleReceipt(payment: InvoicePayment) {
    if (!token) return;
    setActionError(null);
    setDownloadingId(payment.id);
    try {
      saveBlob(
        await downloadReceiptPdf(token, payment.id),
        `receipt-${payment.receiptNumber}.pdf`,
      );
    } catch (err) {
      setActionError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to download the receipt.",
      );
    } finally {
      setDownloadingId(null);
    }
  }

  const unpaid =
    invoices?.filter((invoice) => invoice.status === "Unpaid") ?? [];
  const outstandingCents = unpaid.reduce(
    (sum, invoice) => sum + invoice.balanceCents,
    0,
  );

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <div>
          <h1 className="text-xl font-bold text-brand-primary">Invoices</h1>
          <p className="mt-1 max-w-[62ch] text-[13px] leading-relaxed text-brand-text-muted">
            One invoice is issued every April 30. When the client reports a
            payment, check what arrived and confirm the amount. The invoice is
            marked paid once its payments add up to the total.
          </p>
        </div>
        {invoices && invoices.length > 0 ? (
          <p className="text-right">
            <span className="block text-xs text-brand-text-muted">
              Outstanding
            </span>
            <span className="tabular-nums-money text-xl font-bold text-brand-primary">
              {formatCents(outstandingCents)}
            </span>
          </p>
        ) : null}
      </div>

      {error ? (
        <p
          role="alert"
          className="mt-7 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700"
        >
          {error}
        </p>
      ) : !invoices ? (
        <div className="mt-7 space-y-2.5" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-[60px] animate-pulse rounded-2xl border border-brand-border bg-white/70"
            />
          ))}
        </div>
      ) : (
        <div className="anim-enter mt-7 flex flex-col gap-8">
          {pendingSubmissions.length > 0 ? (
            <section aria-labelledby="reviewHeading">
              <div className="mb-3 flex items-baseline gap-2.5">
                <h2
                  id="reviewHeading"
                  className="text-[13px] font-bold text-brand-primary"
                >
                  Payments to review
                </h2>
                <span className="tabular-nums-money rounded-full bg-brand-primary px-2 text-[11px] font-bold leading-5 text-white">
                  {pendingSubmissions.length}
                </span>
              </div>
              <ul className="grid gap-3 lg:grid-cols-2">
                {pendingSubmissions.map((submission) => (
                  <li
                    key={submission.id}
                    className="anim-enter flex items-center gap-4 rounded-2xl border border-brand-border bg-white p-4"
                  >
                    <ReceiptThumb
                      submission={submission}
                      className="h-16 w-14 shrink-0 rounded-lg border border-brand-border bg-brand-bg"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-brand-primary">
                        {formatCents(
                          submission.amountCents ??
                            submission.invoice.balanceCents,
                        )}
                        <span className="ml-2 text-xs font-semibold text-brand-text-muted">
                          {invoiceNumber(submission.invoice)}
                        </span>
                      </p>
                      {submission.amountCents !== null &&
                      submission.amountCents !==
                        submission.invoice.balanceCents ? (
                        <p className="text-xs text-brand-text-muted">
                          of {formatCents(submission.invoice.balanceCents)} left
                        </p>
                      ) : null}
                      <p className="mt-0.5 truncate text-xs text-brand-text-muted">
                        Ref{" "}
                        <span className="font-mono text-brand-primary">
                          {submission.referenceNumber}
                        </span>
                      </p>
                      <p className="text-xs text-brand-text-muted">
                        Sent {dateTime.format(new Date(submission.submittedAt))}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openReview(submission)}
                      className={`inline-flex min-h-10 items-center rounded-lg bg-brand-primary px-4 text-sm font-bold text-white transition-colors hover:bg-brand-primary-hover ${FOCUS}`}
                    >
                      Review
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section aria-labelledby="allHeading">
            <h2
              id="allHeading"
              className="mb-3 text-[13px] font-bold text-brand-primary"
            >
              All invoices
            </h2>

            {actionError ? (
              <p
                role="alert"
                className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
              >
                {actionError}
              </p>
            ) : null}

            {invoices.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-brand-border bg-white/60 px-5 py-6 text-[13px] text-brand-text-muted">
                No invoices yet. They&apos;re issued on April 30 once a yearly
                price is set on the Subscription page.
              </p>
            ) : (
              <div className="overflow-hidden rounded-2xl border border-brand-border bg-white">
                <div className="hidden grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_52px] gap-4 border-b border-brand-border px-5 py-2.5 text-xs font-semibold text-brand-text-muted md:grid">
                  <span>Invoice</span>
                  <span>Issued</span>
                  <span className="text-right">Amount</span>
                  <span>Status</span>
                  <span className="sr-only">PDF</span>
                </div>
                <ul>
                  {invoices.map((invoice) => {
                    const state = invoiceState(invoice);
                    const open = openId === invoice.id;
                    const pending = pendingSubmissions.find(
                      (s) => s.invoiceId === invoice.id,
                    );
                    return (
                      <li
                        key={invoice.id}
                        className="border-b border-brand-border last:border-b-0"
                      >
                        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-5 py-3 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_52px]">
                          <button
                            type="button"
                            onClick={() => setOpenId(open ? null : invoice.id)}
                            aria-expanded={open}
                            className={`flex min-w-0 items-center gap-2.5 rounded-lg text-left ${FOCUS}`}
                          >
                            <svg
                              width="12"
                              height="12"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth={2.6}
                              aria-hidden="true"
                              className={`shrink-0 text-slate-500 transition-transform duration-200 ${open ? "rotate-90" : ""}`}
                            >
                              <path d="m9 6 6 6-6 6" />
                            </svg>
                            <span className="min-w-0">
                              <span className="block text-sm font-bold text-brand-primary">
                                {invoiceNumber(invoice)}
                              </span>
                              <span className="block truncate text-xs text-brand-text-muted">
                                {formatPeriod(invoice.year, invoice.month)}
                              </span>
                            </span>
                          </button>
                          <span className="hidden text-[13px] text-brand-text-muted md:block">
                            {shortDate.format(issueDate(invoice.year))}
                          </span>
                          <span className="tabular-nums-money text-right text-sm font-semibold text-brand-primary">
                            {formatCents(invoice.amountCents)}
                            {invoice.status === "Unpaid" &&
                            invoice.paidCents > 0 ? (
                              <span className="block text-xs font-normal text-brand-text-muted">
                                {formatCents(invoice.balanceCents)} left
                              </span>
                            ) : null}
                          </span>
                          <span className="col-start-2 row-start-2 justify-self-end md:col-auto md:row-auto md:justify-self-start">
                            <Chip tone={state.tone}>{state.label}</Chip>
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDownload(invoice)}
                            disabled={downloadingId === invoice.id}
                            aria-label={`Download ${invoiceNumber(invoice)} as PDF`}
                            title="Download PDF"
                            className={`hidden h-10 w-10 items-center justify-center justify-self-end rounded-lg text-slate-500 transition-colors hover:bg-brand-bg hover:text-brand-primary disabled:opacity-50 md:flex ${FOCUS}`}
                          >
                            <DownloadIcon />
                          </button>
                        </div>

                        {open ? (
                          <div className="anim-enter grid gap-6 border-t border-brand-border bg-brand-bg/60 px-5 py-5 md:grid-cols-2 md:pl-[46px]">
                            <div>
                              <h3 className="text-xs font-bold text-brand-primary">
                                Line items
                              </h3>
                              <dl className="mt-2 divide-y divide-brand-border text-[13px]">
                                {(
                                  invoice.items ?? [
                                    {
                                      label:
                                        "Annual Website Maintenance and Hosting",
                                      amountCents: invoice.amountCents,
                                    },
                                  ]
                                ).map((item, idx) => (
                                  <div
                                    key={idx}
                                    className="flex justify-between gap-4 py-2"
                                  >
                                    <dt className="text-brand-text-muted">
                                      {item.label}
                                    </dt>
                                    <dd className="tabular-nums-money font-semibold text-brand-primary">
                                      {formatCents(item.amountCents)}
                                    </dd>
                                  </div>
                                ))}
                              </dl>
                              {invoice.payments.length > 0 ? (
                                <>
                                  <h3 className="mt-5 text-xs font-bold text-brand-primary">
                                    Payments received
                                  </h3>
                                  <ul className="mt-2 divide-y divide-brand-border text-[13px]">
                                    {invoice.payments.map((payment) => (
                                      <li
                                        key={payment.id}
                                        className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2"
                                      >
                                        <span className="min-w-0 flex-1 text-brand-text-muted">
                                          {shortDate.format(
                                            new Date(payment.receivedAt),
                                          )}
                                          {payment.referenceNumber ? (
                                            <span className="font-mono text-brand-primary">
                                              {" "}
                                              {payment.referenceNumber}
                                            </span>
                                          ) : (
                                            " recorded by hand"
                                          )}
                                        </span>
                                        <span className="tabular-nums-money font-semibold text-brand-primary">
                                          {formatCents(payment.amountCents)}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => handleReceipt(payment)}
                                          disabled={
                                            downloadingId === payment.id
                                          }
                                          className={`inline-flex min-h-8 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-brand-primary transition-colors hover:bg-white disabled:opacity-60 ${FOCUS}`}
                                        >
                                          <DownloadIcon />
                                          {downloadingId === payment.id
                                            ? "Preparing…"
                                            : payment.receiptNumber}
                                        </button>
                                      </li>
                                    ))}
                                  </ul>
                                  {invoice.status === "Unpaid" ? (
                                    <p className="tabular-nums-money mt-1 text-xs font-semibold text-brand-primary">
                                      {formatCents(invoice.balanceCents)} left
                                      to pay
                                    </p>
                                  ) : null}
                                </>
                              ) : null}
                              <div className="mt-3 flex flex-wrap gap-2.5">
                                <button
                                  type="button"
                                  onClick={() => handleDownload(invoice)}
                                  disabled={downloadingId === invoice.id}
                                  className={SECONDARY_BUTTON}
                                >
                                  <DownloadIcon />
                                  {downloadingId === invoice.id
                                    ? "Preparing…"
                                    : "Download PDF"}
                                </button>
                                {pending ? (
                                  <button
                                    type="button"
                                    onClick={() => openReview(pending)}
                                    className={SECONDARY_BUTTON}
                                  >
                                    Review payment
                                  </button>
                                ) : null}
                              </div>
                            </div>

                            <div>
                              <h3 className="text-xs font-bold text-brand-primary">
                                Payments reported
                              </h3>
                              {invoice.submissions.length === 0 ? (
                                <p className="mt-2 text-[13px] text-brand-text-muted">
                                  {invoice.payments.length > 0
                                    ? "Recorded by hand, without a report from the client."
                                    : "The client hasn't reported a payment yet."}
                                </p>
                              ) : (
                                <ol className="mt-2 space-y-2">
                                  {invoice.submissions.map((submission) => (
                                    <li
                                      key={submission.id}
                                      className="rounded-xl border border-brand-border bg-white px-3.5 py-2.5 text-[13px]"
                                    >
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <span className="font-mono text-brand-primary">
                                          {submission.referenceNumber}
                                          {submission.amountCents !== null ? (
                                            <span className="tabular-nums-money ml-2 font-sans font-semibold">
                                              {formatCents(
                                                submission.amountCents,
                                              )}
                                            </span>
                                          ) : null}
                                        </span>
                                        <Chip
                                          tone={
                                            submission.status === "Approved"
                                              ? "paid"
                                              : submission.status === "Rejected"
                                                ? "rejected"
                                                : "review"
                                          }
                                        >
                                          {submission.status === "Pending"
                                            ? "Waiting for review"
                                            : submission.status}
                                        </Chip>
                                      </div>
                                      <p className="mt-0.5 text-xs text-brand-text-muted">
                                        Sent{" "}
                                        {dateTime.format(
                                          new Date(submission.submittedAt),
                                        )}
                                      </p>
                                      {submission.reviewNote ? (
                                        <p className="mt-1 text-xs text-red-800">
                                          Reason given: {submission.reviewNote}
                                        </p>
                                      ) : null}
                                    </li>
                                  ))}
                                </ol>
                              )}
                              {invoice.status === "Unpaid" && !pending ? (
                                <p className="mt-3 text-xs leading-relaxed text-brand-text-muted">
                                  Paid without reporting it here?{" "}
                                  <button
                                    type="button"
                                    onClick={() => openReconcile(invoice)}
                                    className={`rounded font-semibold text-brand-primary underline decoration-brand-primary/30 underline-offset-2 hover:decoration-brand-primary ${FOCUS}`}
                                  >
                                    Record a payment
                                  </button>
                                </p>
                              ) : null}
                            </div>
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </section>
        </div>
      )}

      {reviewing ? (
        <Dialog
          labelledBy="reviewTitle"
          onClose={() => !reviewSubmitting && setReviewing(null)}
          size="xl"
        >
          <div className="relative grid md:grid-cols-[minmax(0,1fr)_340px]">
            {/* In the corner, so on a phone it's on screen above the receipt instead of below it. */}
            <button
              type="button"
              aria-label="Close"
              disabled={reviewSubmitting}
              onClick={() => setReviewing(null)}
              className={`absolute right-3 top-3 z-10 flex h-10 w-10 items-center justify-center rounded-lg bg-white/90 text-brand-text-muted transition-colors hover:bg-brand-bg hover:text-brand-primary disabled:opacity-50 ${FOCUS}`}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2.2}
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
            <div className="h-[55vh] overflow-hidden rounded-t-2xl bg-neutral-900 md:h-[min(72vh,760px)] md:rounded-l-2xl md:rounded-tr-none">
              <ReceiptPane
                key={reviewing.id}
                url={reviewing.receiptUrl}
                mimeType={reviewing.receiptMimeType}
                label={`Receipt for reference ${reviewing.referenceNumber}`}
              />
            </div>

            <div className="flex flex-col p-6">
              <h3
                id="reviewTitle"
                className="pr-10 text-base font-bold text-brand-primary"
              >
                Review payment
              </h3>
              <dl className="mt-4 space-y-3 text-[13px]">
                <div>
                  <dt className="text-xs text-brand-text-muted">Invoice</dt>
                  <dd className="font-semibold text-brand-primary">
                    {invoiceNumber(reviewing.invoice)},{" "}
                    {formatPeriod(
                      reviewing.invoice.year,
                      reviewing.invoice.month,
                    )}
                  </dd>
                </div>
                <div className="flex gap-6">
                  <div>
                    <dt className="text-xs text-brand-text-muted">
                      Client says they sent
                    </dt>
                    <dd className="tabular-nums-money text-lg font-bold text-brand-primary">
                      {reviewing.amountCents !== null
                        ? formatCents(reviewing.amountCents)
                        : "Not given"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-brand-text-muted">
                      Left on invoice
                    </dt>
                    <dd className="tabular-nums-money text-lg font-bold text-brand-primary">
                      {formatCents(reviewing.invoice.balanceCents)}
                    </dd>
                    {reviewing.invoice.paidCents > 0 ? (
                      <dd className="tabular-nums-money text-xs text-brand-text-muted">
                        of {formatCents(reviewing.invoice.amountCents)}
                      </dd>
                    ) : null}
                  </div>
                </div>
                <div>
                  <dt className="text-xs text-brand-text-muted">
                    Reference number
                  </dt>
                  <dd className="flex items-center justify-between gap-3">
                    <span className="break-all font-mono font-semibold text-brand-primary">
                      {reviewing.referenceNumber}
                    </span>
                    <CopyReference value={reviewing.referenceNumber} />
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-brand-text-muted">Sent</dt>
                  <dd className="text-brand-primary">
                    {dateTime.format(new Date(reviewing.submittedAt))}
                  </dd>
                </div>
              </dl>
              <a
                href={reviewing.receiptUrl}
                target="_blank"
                rel="noreferrer"
                className={`mt-3 w-fit rounded text-xs font-semibold text-brand-primary underline decoration-brand-primary/30 underline-offset-2 hover:decoration-brand-primary ${FOCUS}`}
              >
                Open receipt in a new tab
              </a>

              <p className="mt-5 text-xs leading-relaxed text-brand-text-muted">
                Find this reference in your account and enter the amount that
                actually arrived.
              </p>

              {rejecting ? null : (
                <div className="mt-4">
                  <AmountReceived
                    id="received-amount"
                    value={receivedInput}
                    onChange={setReceivedInput}
                    balanceCents={reviewing.invoice.balanceCents}
                  />
                </div>
              )}

              {rejecting ? (
                <div className="mt-4">
                  <label
                    htmlFor="reject-note"
                    className="block text-xs font-semibold text-brand-primary"
                  >
                    Reason (the client sees this and gets it by email)
                  </label>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {REJECT_REASONS.map((reason) => (
                      <button
                        key={reason}
                        type="button"
                        onClick={() => setRejectNote(reason)}
                        aria-pressed={rejectNote === reason}
                        className={`rounded-full border px-2.5 py-1 text-left text-xs font-semibold transition-colors ${FOCUS} ${
                          rejectNote === reason
                            ? "border-brand-primary bg-brand-primary text-white"
                            : "border-brand-border text-brand-primary hover:border-brand-primary/40"
                        }`}
                      >
                        {reason}
                      </button>
                    ))}
                  </div>
                  <textarea
                    id="reject-note"
                    autoFocus
                    rows={3}
                    maxLength={500}
                    value={rejectNote}
                    onChange={(event) => setRejectNote(event.target.value)}
                    placeholder="Or write what the client should fix"
                    className={`${FIELD} resize-y py-2.5`}
                  />
                </div>
              ) : null}

              {reviewError ? (
                <p role="alert" className="mt-3 text-sm text-red-700">
                  {reviewError}
                </p>
              ) : null}

              <div className="mt-auto grid grid-cols-[1fr_auto] gap-2.5 pt-6">
                {rejecting ? (
                  <>
                    <button
                      type="button"
                      disabled={reviewSubmitting || !rejectNote.trim()}
                      onClick={() => handleReview("reject")}
                      className={`inline-flex min-h-10 items-center justify-center whitespace-nowrap rounded-lg bg-red-700 px-4 text-sm font-bold text-white transition-colors hover:bg-red-800 disabled:opacity-50 ${FOCUS}`}
                    >
                      {reviewSubmitting ? "Saving…" : "Reject payment"}
                    </button>
                    <button
                      type="button"
                      disabled={reviewSubmitting}
                      onClick={() => setRejecting(false)}
                      className={SECONDARY_BUTTON}
                    >
                      Back
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={
                        reviewSubmitting || parsePesos(receivedInput) === null
                      }
                      onClick={() => handleReview("approve")}
                      className={`inline-flex min-h-10 items-center justify-center whitespace-nowrap rounded-lg bg-emerald-700 px-4 text-sm font-bold text-white transition-colors hover:bg-emerald-800 disabled:opacity-50 ${FOCUS}`}
                    >
                      {reviewSubmitting
                        ? "Saving…"
                        : parsePesos(receivedInput)
                          ? `Confirm ${formatCents(parsePesos(receivedInput)!)}`
                          : "Confirm amount"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRejecting(true)}
                      className={SECONDARY_BUTTON}
                    >
                      Reject
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </Dialog>
      ) : null}

      {reconcileInvoice ? (
        <Dialog
          labelledBy="reconcileTitle"
          onClose={() => !reconcileSubmitting && closeReconcile()}
        >
          <form onSubmit={handleReconcile} className="p-7">
            <h3
              id="reconcileTitle"
              className="text-base font-bold text-brand-primary"
            >
              Record a payment for {invoiceNumber(reconcileInvoice)}
            </h3>
            <p className="mt-2 text-[13px] leading-relaxed text-brand-text-muted">
              For money the client sent without reporting it here. Record it
              only once you&apos;ve seen it arrive.{" "}
              <span className="tabular-nums-money font-semibold text-brand-primary">
                {formatCents(reconcileInvoice.balanceCents)}
              </span>{" "}
              is left to pay. The client gets a receipt by email.
            </p>
            <div className="mt-4 flex flex-col gap-4">
              <AmountReceived
                id="record-amount"
                value={reconcileAmount}
                onChange={setReconcileAmount}
                balanceCents={reconcileInvoice.balanceCents}
              />
              <label className="block text-xs font-semibold text-brand-primary">
                Reference number{" "}
                <span className="font-normal text-brand-text-muted">
                  (optional)
                </span>
                <input
                  type="text"
                  maxLength={100}
                  value={reconcileReference}
                  onChange={(event) =>
                    setReconcileReference(event.target.value)
                  }
                  className={FIELD}
                />
              </label>
            </div>
            {reconcileError ? (
              <p role="alert" className="mt-3 text-sm text-red-700">
                {reconcileError}
              </p>
            ) : null}
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={closeReconcile}
                className={SECONDARY_BUTTON}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  reconcileSubmitting || parsePesos(reconcileAmount) === null
                }
                className={`inline-flex min-h-10 items-center rounded-lg bg-brand-primary px-4 text-sm font-bold text-white transition-colors hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS}`}
              >
                {reconcileSubmitting
                  ? "Recording…"
                  : parsePesos(reconcileAmount)
                    ? `Record ${formatCents(parsePesos(reconcileAmount)!)}`
                    : "Record payment"}
              </button>
            </div>
          </form>
        </Dialog>
      ) : null}
    </>
  );
}
