import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import {
  ApiClientError,
  fetchBillingOverview,
  downloadReceiptPdf,
  fetchInvoices,
  lastSeen,
  submitPayment,
  type BillingOverview,
  type Invoice,
  type PaymentSubmission,
} from "../lib/api";
import { PaymentMethodCard } from "../components/PaymentMethodCard";
import { Chip, DownloadIcon, FIELD, FOCUS, PAY_BUTTON, SECONDARY_BUTTON, invoiceNumber, invoiceTone } from "../components/ui";
import { ReceiptViewer } from "../components/ReceiptViewer";
import { formatCents, formatDate, formatPeriod, parsePesos, pesosInput, sentence } from "../lib/format";
import { saveBlob } from "../lib/download";

const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;

const isChecking = (invoice: Invoice) => invoice.submissions[0]?.status === "Pending";

function formatSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function Step({ n, title, children, i }: { n: number; title: string; children: ReactNode; i: number }) {
  return (
    <section aria-labelledby={`step-${n}`} className="anim-enter" style={{ "--i": i } as CSSProperties}>
      <div className="flex items-center gap-3">
        <span className="tabular-nums-money flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-primary text-[13px] font-bold text-white" aria-hidden="true">
          {n}
        </span>
        <h2 id={`step-${n}`} className="text-[15px] font-bold text-brand-primary">
          {title}
        </h2>
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

const TEXT_BUTTON = `inline-flex min-h-9 items-center rounded-lg px-2.5 text-xs font-semibold transition-colors ${FOCUS}`;

/**
 * The receipt picker. Empty, it's one large target; once a file is chosen it shows a thumbnail the client can open
 * full size, so they can check it's the right screenshot before sending. The native input stays for keyboard and
 * screen-reader use.
 */
function ReceiptField({ file, onChange }: { file: File | null; onChange: (file: File | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const isImage = file?.type.startsWith("image/") ?? false;

  // A local URL for the chosen file, released when the file changes or the form goes away.
  useEffect(() => {
    if (!file) return setUrl(null);
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  function clear() {
    if (input.current) input.current.value = "";
    onChange(null);
  }

  return (
    <div>
      <span id="receipt-label" className="text-[13px] font-semibold text-brand-primary">
        Receipt
      </span>
      <input
        ref={input}
        id="receipt-input"
        type="file"
        required
        accept="image/*,application/pdf"
        aria-labelledby="receipt-label"
        aria-describedby="receipt-hint"
        tabIndex={file ? -1 : 0}
        onChange={(e) => onChange(e.target.files?.[0] ?? null)}
        className="peer sr-only"
      />

      {!file ? (
        <label
          htmlFor="receipt-input"
          className="mt-1.5 flex min-h-20 cursor-pointer items-center gap-4 rounded-xl border border-dashed border-brand-primary/25 bg-brand-bg/60 px-4 py-3.5 transition-colors hover:border-brand-primary/50 hover:bg-brand-bg peer-focus-visible:ring-2 peer-focus-visible:ring-brand-secondary peer-focus-visible:ring-offset-2"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white text-brand-primary ring-1 ring-inset ring-brand-border" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
              <path d="M12 16V4m0 0L7 9m5-5l5 5M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" />
            </svg>
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-semibold text-brand-primary">Choose a screenshot, photo or PDF</span>
            <span id="receipt-hint" className="block text-xs text-brand-text-muted">
              Your payment confirmation, or a photo of the check or deposit slip. Up to 10 MB.
            </span>
          </span>
        </label>
      ) : (
        <div className="anim-enter mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-brand-border bg-white p-3">
          <button
            type="button"
            onClick={() => setPreviewing(true)}
            className={`group relative h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-brand-bg ring-1 ring-inset ring-brand-border ${FOCUS}`}
            aria-label={`Preview ${file.name}`}
          >
            {isImage && url ? (
              <img src={url} alt="" className="h-full w-full object-cover object-top" />
            ) : (
              <span className="flex h-full w-full flex-col items-center justify-center gap-0.5 text-status-bad" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                  <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8zM14 2v6h6" />
                </svg>
                <span className="text-[10px] font-bold">PDF</span>
              </span>
            )}
            <span className="absolute inset-0 flex items-center justify-center bg-brand-primary/55 text-white opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
              </svg>
            </span>
          </button>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-semibold text-brand-primary">{file.name}</div>
            <div className="text-xs text-brand-text-muted">{formatSize(file.size)}</div>
          </div>
          <div className="flex w-full flex-wrap gap-1 sm:w-auto">
            <button type="button" onClick={() => setPreviewing(true)} className={`${TEXT_BUTTON} text-brand-primary hover:bg-brand-bg`}>
              Preview
            </button>
            <button type="button" onClick={() => input.current?.click()} className={`${TEXT_BUTTON} text-brand-primary hover:bg-brand-bg`}>
              Change
            </button>
            <button type="button" onClick={clear} className={`${TEXT_BUTTON} text-brand-text-muted hover:bg-status-bad-bg hover:text-status-bad`}>
              Remove
            </button>
          </div>
        </div>
      )}

      {previewing && file && url ? <ReceiptViewer file={file} url={url} onClose={() => setPreviewing(false)} /> : null}
    </div>
  );
}

/** How much the client sent. Starts at the balance; says plainly what happens when it's less or more. */
function AmountField({
  value,
  onChange,
  balanceCents,
  amountCents,
}: {
  value: string;
  onChange: (value: string) => void;
  balanceCents: number;
  amountCents: number | null;
}) {
  const hint =
    value.trim() === ""
      ? "Enter the amount you sent."
      : amountCents === null
        ? "Enter an amount in pesos, like 15000 or 15,000.50."
        : amountCents < balanceCents
          ? `That's part of the ${formatCents(balanceCents)} due. Once it's confirmed, ${formatCents(balanceCents - amountCents)} stays on the invoice.`
          : amountCents > balanceCents
            ? `That's ${formatCents(amountCents - balanceCents)} more than the ${formatCents(balanceCents)} due. We'll confirm the difference with you.`
            : "The full balance. Change it if you paid only part of it.";
  const invalid = value.trim() !== "" && amountCents === null;

  return (
    <label className="block text-[13px] font-semibold text-brand-primary">
      Amount you sent
      <span className="relative block sm:max-w-sm">
        {/* FIELD puts the input 1.5 down, so the sign starts there too to stay centred on it. */}
        <span className="pointer-events-none absolute bottom-0 left-3 top-1.5 flex items-center text-sm font-semibold text-brand-text-muted" aria-hidden="true">
          ₱
        </span>
        <input
          type="text"
          inputMode="decimal"
          required
          autoComplete="off"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={invalid}
          aria-describedby="amount-hint"
          className={`${FIELD} tabular-nums-money pl-7 ${invalid ? "border-status-bad" : ""}`}
        />
      </span>
      <span id="amount-hint" aria-live="polite" className={`mt-1.5 block text-xs font-normal ${invalid ? "text-status-bad" : "text-brand-text-muted"}`}>
        {hint}
      </span>
    </label>
  );
}

function Sent({ invoice, submission, onAnother }: { invoice: Invoice; submission: PaymentSubmission; onAnother: () => void }) {
  return (
    <div role="status" className="anim-enter rounded-2xl border border-status-ok-line bg-white px-6 py-7 sm:px-7">
      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-status-ok-bg text-status-ok" aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      </span>
      <h3 className="mt-4 text-base font-bold text-brand-primary">Thanks, we have your payment details</h3>
      <p className="mt-1 max-w-[58ch] text-[13px] leading-relaxed text-brand-text-muted">
        {submission.amountCents ? (
          <>
            <span className="tabular-nums-money font-semibold text-brand-primary">{formatCents(submission.amountCents)}</span> with reference{" "}
          </>
        ) : (
          "Reference "
        )}
        <span className="whitespace-nowrap font-semibold text-brand-primary">{submission.referenceNumber}</span> for{" "}
        {formatPeriod(invoice.year, invoice.month)}. We&apos;ll check that it arrived, then email you a receipt. You can follow it on the
        Invoices page.
      </p>
      <div className="mt-5 flex flex-wrap gap-2.5">
        <Link to="/invoices" className={SECONDARY_BUTTON}>
          View invoices
        </Link>
        <button type="button" onClick={onAnother} className={`inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-brand-text-muted hover:text-brand-primary ${FOCUS}`}>
          Report another payment
        </button>
      </div>
    </div>
  );
}

export default function Pay() {
  const [searchParams] = useSearchParams();
  const [overview, setOverview] = useState<BillingOverview | null>(() => lastSeen().overview ?? null);
  const [invoices, setInvoices] = useState<Invoice[] | null>(() => lastSeen().invoices ?? null);
  const [error, setError] = useState<string | null>(null);

  // "Pay this invoice" on the Invoices page arrives with ?invoice=<id> to preselect it.
  const [invoiceId, setInvoiceId] = useState(() => searchParams.get("invoice") ?? "");
  const [referenceNumber, setReferenceNumber] = useState("");
  // What the client typed for the amount, kept per invoice; until they type, the field shows that invoice's balance.
  const [amountInput, setAmountInput] = useState<{ invoiceId: string; value: string } | null>(null);
  const [receiptDownload, setReceiptDownload] = useState<"idle" | "busy" | "failed">("idle");
  const [receipt, setReceipt] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ invoice: Invoice; submission: PaymentSubmission } | null>(null);
  // An invoice already being checked hides the form until the client asks to send another payment for it.
  const [another, setAnother] = useState(false);

  async function load() {
    const [overviewData, invoiceData] = await Promise.all([fetchBillingOverview(), fetchInvoices()]);
    setOverview(overviewData);
    setInvoices(invoiceData);
  }

  useEffect(() => {
    load().catch((err) => setError(err instanceof ApiClientError ? err.message : "We couldn't load your balance. Please refresh the page."));
  }, []);

  const unpaid = (invoices ?? []).filter((i) => i.status === "Unpaid").sort((a, b) => a.year - b.year || a.month - b.month);
  const selected = unpaid.find((i) => i.id === invoiceId) ?? unpaid.find((i) => !isChecking(i)) ?? unpaid[0] ?? null;
  const methods = [...(overview?.paymentMethods ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);
  const due = overview?.outstandingBalanceCents ?? 0;
  const latest = selected?.submissions[0];
  const showForm = selected && (!isChecking(selected) || another);
  const amountValue = selected ? (amountInput?.invoiceId === selected.id ? amountInput.value : pesosInput(selected.balanceCents)) : "";
  const amountCents = parsePesos(amountValue);
  const latestPayment = (invoices ?? []).flatMap((i) => i.payments).sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))[0];

  async function downloadLatestReceipt() {
    if (!latestPayment) return;
    setReceiptDownload("busy");
    try {
      saveBlob(await downloadReceiptPdf(latestPayment.id), `receipt-${latestPayment.receiptNumber}.pdf`);
      setReceiptDownload("idle");
    } catch {
      setReceiptDownload("failed");
    }
  }

  function chooseReceipt(file: File | null) {
    setSubmitError(null);
    if (file && file.size > MAX_RECEIPT_BYTES) {
      setSubmitError("That file is over 10 MB. Please choose a smaller one, or take a screenshot instead.");
      setReceipt(null);
      return;
    }
    setReceipt(file);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!selected || !receipt || !referenceNumber.trim() || !amountCents) return;
    setSubmitError(null);
    setSubmitting(true);
    try {
      const submission = await submitPayment(selected.id, referenceNumber.trim(), amountCents, receipt);
      setSent({ invoice: selected, submission });
      setReferenceNumber("");
      setAmountInput(null);
      setReceipt(null);
      setAnother(false);
      await load();
    } catch (err) {
      setSubmitError(err instanceof ApiClientError ? err.message : "Your payment details didn't go through. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const methodGrid =
    methods.length > 0 ? (
      <div className="@container">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 @xl:grid-cols-2">
          {methods.map((method) => (
            <div key={method.id} className="[&>article]:h-full">
              <PaymentMethodCard method={method} />
            </div>
          ))}
        </div>
      </div>
    ) : (
      <p className="rounded-2xl border border-brand-border bg-white px-6 py-5 text-[13px] text-brand-text-muted">
        We haven&apos;t added our payment details here yet. Please contact us and we&apos;ll tell you how to pay.
      </p>
    );

  return (
    <>
      <h1 className="text-xl font-bold text-brand-primary">Pay</h1>
      <p className="mt-1 max-w-[60ch] text-[13px] leading-relaxed text-brand-text-muted">
        Send the payment with any of the methods below, then tell us about it here so we can confirm it and mark your
        invoice paid.
      </p>

      {error ? (
        <p role="alert" className="mt-7 rounded-xl border border-status-bad-line bg-status-bad-bg px-4 py-3 text-[13px] text-status-bad">
          {error}
        </p>
      ) : !overview || !invoices ? (
        <div className="mt-7 flex flex-col gap-4" aria-hidden="true">
          <div className="h-28 animate-pulse rounded-2xl bg-white" />
          <div className="h-52 animate-pulse rounded-2xl bg-white/70" />
        </div>
      ) : unpaid.length === 0 ? (
        <div className="mt-7 flex flex-col gap-9">
          <div className="anim-enter flex items-start gap-4 rounded-2xl border border-brand-border bg-white px-6 py-5 sm:px-7">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-status-ok-bg text-status-ok" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
            </span>
            <div>
              <h2 className="text-[15px] font-bold text-brand-primary">You&apos;re all paid up</h2>
              <p className="mt-0.5 text-[13px] text-brand-text-muted">
                Nothing is due right now. Your next invoice is issued on {formatDate(overview.nextBillingDate)}.
              </p>
              {latestPayment ? (
                <p className="mt-3 text-[13px] text-brand-text-muted">
                  <button
                    type="button"
                    onClick={downloadLatestReceipt}
                    disabled={receiptDownload === "busy"}
                    className={`inline-flex min-h-6 items-center gap-1.5 rounded font-semibold text-brand-primary underline decoration-brand-primary/30 underline-offset-2 hover:decoration-brand-primary disabled:opacity-60 ${FOCUS}`}
                  >
                    <DownloadIcon />
                    {receiptDownload === "busy" ? "Preparing…" : `Download your latest receipt (${latestPayment.receiptNumber})`}
                  </button>
                  {receiptDownload === "failed" ? <span role="alert" className="ml-2 text-status-bad">That didn&apos;t download. Please try again.</span> : null}
                </p>
              ) : null}
            </div>
          </div>
          <section aria-labelledby="methods-heading" className="anim-enter" style={{ "--i": 1 } as CSSProperties}>
            <h2 id="methods-heading" className="text-sm font-bold text-brand-primary">
              How to pay
            </h2>
            <p className="mt-0.5 text-[13px] text-brand-text-muted">For when your next invoice arrives.</p>
            <div className="mt-4">{methodGrid}</div>
          </section>
        </div>
      ) : (
        <div className="mt-7 flex flex-col gap-10">
          {/* What's owed: the total, and each invoice in it when there's more than one. */}
          <div className="anim-enter rounded-2xl bg-brand-primary px-6 py-6 text-white sm:px-7">
            <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
              <div>
                <div className="text-xs font-semibold text-on-brand-muted">Amount due</div>
                <div className="tabular-nums-money mt-0.5 text-[32px] font-bold leading-none">{formatCents(due)}</div>
              </div>
              {unpaid.length === 1 ? (
                <div className="text-[13px] text-on-brand sm:text-right">
                  {formatPeriod(unpaid[0].year, unpaid[0].month)}
                  <div className="text-xs text-on-brand-muted">
                    {invoiceNumber(unpaid[0])}
                    {unpaid[0].paidCents > 0 ? `, ${formatCents(unpaid[0].paidCents)} of ${formatCents(unpaid[0].amountCents)} paid` : ""}
                  </div>
                </div>
              ) : null}
            </div>
            {unpaid.length > 1 ? (
              <ul className="mt-5 divide-y divide-white/10 border-t border-white/10">
                {unpaid.map((invoice) => (
                  <li key={invoice.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 text-[13px]">
                    <span className="text-on-brand">
                      {formatPeriod(invoice.year, invoice.month)} <span className="text-xs text-on-brand-muted">{invoiceNumber(invoice)}</span>
                    </span>
                    <span className="tabular-nums-money font-semibold">
                      {formatCents(invoice.balanceCents)}
                      {invoice.paidCents > 0 ? <span className="ml-1.5 text-xs font-normal text-on-brand-muted">left</span> : null}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          <Step n={1} title="Send the payment" i={1}>
            {methodGrid}
          </Step>

          <Step n={2} title={!sent && selected && isChecking(selected) && !another ? "Payment sent" : "Tell us you've paid"} i={2}>
            {sent ? (
              <Sent invoice={sent.invoice} submission={sent.submission} onAnother={() => setSent(null)} />
            ) : (
              <div className="rounded-2xl border border-brand-border bg-white">
                {unpaid.length > 1 ? (
                  <fieldset className="border-b border-brand-border px-6 py-5 sm:px-7">
                    <legend className="text-[13px] font-semibold text-brand-primary">Which invoice is this for?</legend>
                    <div className="mt-2.5 flex flex-col gap-2">
                      {unpaid.map((invoice) => {
                        const status = invoiceTone(invoice);
                        const checked = selected?.id === invoice.id;
                        return (
                          <label
                            key={invoice.id}
                            className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-4 py-2.5 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-secondary ${
                              checked ? "border-brand-primary bg-brand-bg/70" : "border-brand-border hover:border-brand-primary/40"
                            }`}
                          >
                            <input
                              type="radio"
                              name="invoice"
                              value={invoice.id}
                              checked={checked}
                              onChange={() => {
                                setInvoiceId(invoice.id);
                                setAnother(false);
                              }}
                              className="h-4 w-4 accent-brand-primary"
                            />
                            <span className="min-w-0 flex-1 text-[13px] font-semibold text-brand-primary">
                              {formatPeriod(invoice.year, invoice.month)}
                            </span>
                            {status.tone !== "unpaid" ? <Chip tone={status.tone}>{status.label}</Chip> : null}
                            <span className="tabular-nums-money text-[13px] font-semibold text-brand-primary">{formatCents(invoice.balanceCents)}</span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                ) : null}

                {selected && latest?.status === "Rejected" ? (
                  <div className="mx-6 mt-6 rounded-xl border border-status-bad-line bg-status-bad-bg p-4 sm:mx-7 sm:p-5">
                    <div className="flex items-start gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-status-bad" aria-hidden="true">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round">
                          <path d="M12 7v6M12 17h.01" />
                        </svg>
                      </span>
                      <div className="min-w-0 pt-0.5">
                        <h3 className="text-sm font-bold text-status-bad">We couldn&apos;t confirm your last payment</h3>
                        <p className="mt-1 text-[13px] leading-relaxed text-status-bad">
                          {latest.reviewNote ? (
                            <>
                              <span className="font-semibold">Reason:</span> {sentence(latest.reviewNote)}
                            </>
                          ) : (
                            "We couldn't match it to a payment we received."
                          )}
                        </p>
                      </div>
                    </div>
                    <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 rounded-lg bg-white/70 px-4 py-3 sm:grid-cols-4">
                      {latest.amountCents ? (
                        <div>
                          <dt className="text-xs text-brand-text-muted">Amount</dt>
                          <dd className="tabular-nums-money mt-0.5 text-[13px] font-semibold text-brand-primary">{formatCents(latest.amountCents)}</dd>
                        </div>
                      ) : null}
                      <div className="min-w-0">
                        <dt className="text-xs text-brand-text-muted">Reference</dt>
                        <dd className="mt-0.5 break-all text-[13px] font-semibold text-brand-primary">{latest.referenceNumber}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-brand-text-muted">Sent</dt>
                        <dd className="mt-0.5 text-[13px] font-semibold text-brand-primary">{formatDate(latest.submittedAt)}</dd>
                      </div>
                      {latest.reviewedAt ? (
                        <div>
                          <dt className="text-xs text-brand-text-muted">Reviewed</dt>
                          <dd className="mt-0.5 text-[13px] font-semibold text-brand-primary">{formatDate(latest.reviewedAt)}</dd>
                        </div>
                      ) : null}
                    </dl>
                    <p className="mt-3 text-[13px] leading-relaxed text-status-bad">
                      The invoice is still unpaid. Check the reference number and the amount, then send the details again below.
                    </p>
                  </div>
                ) : null}

                {selected && isChecking(selected) && latest ? (
                  <div className="px-6 py-6 sm:px-7">
                    <div className="flex items-start gap-4">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-status-info-bg text-brand-primary" aria-hidden="true">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round">
                          <circle cx="12" cy="12" r="9" />
                          <path d="M12 7.5V12l3 2" />
                        </svg>
                      </span>
                      <div className="min-w-0 pt-0.5">
                        <h3 className="text-base font-bold text-brand-primary">We&apos;re checking your payment</h3>
                        <p className="mt-1 max-w-[58ch] text-[13px] leading-relaxed text-brand-text-muted">
                          The {formatPeriod(selected.year, selected.month)} invoice shows as paid once it&apos;s confirmed. There&apos;s nothing
                          more you need to do.
                        </p>
                      </div>
                    </div>

                    <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-3 rounded-xl bg-brand-bg px-4 py-3.5 sm:grid-cols-4">
                      {latest.amountCents ? (
                        <div>
                          <dt className="text-xs text-brand-text-muted">Amount</dt>
                          <dd className="tabular-nums-money mt-0.5 text-sm font-semibold text-brand-primary">{formatCents(latest.amountCents)}</dd>
                        </div>
                      ) : null}
                      <div className="min-w-0">
                        <dt className="text-xs text-brand-text-muted">Reference</dt>
                        <dd className="mt-0.5 break-all text-sm font-semibold text-brand-primary">{latest.referenceNumber}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-brand-text-muted">Sent</dt>
                        <dd className="mt-0.5 text-sm font-semibold text-brand-primary">{formatDate(latest.submittedAt)}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-brand-text-muted">Invoice</dt>
                        <dd className="mt-0.5 whitespace-nowrap text-sm font-semibold text-brand-primary">{invoiceNumber(selected)}</dd>
                      </div>
                    </dl>

                    {!another ? (
                      <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
                        <span className="text-[13px] text-brand-text-muted">Sent the wrong details, or paid in parts?</span>
                        <button type="button" onClick={() => setAnother(true)} className={SECONDARY_BUTTON}>
                          Send another payment
                        </button>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {showForm ? (
                  <form onSubmit={handleSubmit} className={`flex flex-col gap-5 px-6 pb-6 sm:px-7 ${isChecking(selected) ? "border-t border-brand-border pt-5" : "pt-5"}`}>
                    {unpaid.length === 1 ? (
                      <p className="text-[13px] text-brand-text-muted">
                        For the {formatPeriod(selected.year, selected.month)} invoice,{" "}
                        <span className="tabular-nums-money font-semibold text-brand-primary">{formatCents(selected.balanceCents)}</span>
                        {selected.paidCents > 0 ? ` left of ${formatCents(selected.amountCents)}` : " due"}.
                      </p>
                    ) : null}

                    <AmountField
                      value={amountValue}
                      onChange={(value) => setAmountInput({ invoiceId: selected.id, value })}
                      balanceCents={selected.balanceCents}
                      amountCents={amountCents}
                    />

                    <label className="block text-[13px] font-semibold text-brand-primary">
                      Reference number
                      <input
                        type="text"
                        required
                        maxLength={100}
                        autoComplete="off"
                        value={referenceNumber}
                        onChange={(e) => setReferenceNumber(e.target.value)}
                        aria-describedby="reference-hint"
                        className={`${FIELD} sm:max-w-sm`}
                      />
                      <span id="reference-hint" className="mt-1.5 block text-xs font-normal text-brand-text-muted">
                        On your transfer confirmation. For a check, use the check number.
                      </span>
                    </label>

                    <ReceiptField file={receipt} onChange={chooseReceipt} />

                    {submitError ? (
                      <p role="alert" className="rounded-xl border border-status-bad-line bg-status-bad-bg px-4 py-3 text-[13px] text-status-bad">
                        {submitError}
                      </p>
                    ) : null}

                    <div>
                      <button type="submit" disabled={submitting || !receipt || !referenceNumber.trim() || !amountCents} className={`${PAY_BUTTON} w-full sm:w-auto`}>
                        {submitting ? "Sending…" : "Send payment details"}
                      </button>
                    </div>
                  </form>
                ) : null}
              </div>
            )}
          </Step>
        </div>
      )}
    </>
  );
}
