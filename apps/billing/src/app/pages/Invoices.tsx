import { useEffect, useState, type CSSProperties } from "react";
import { Link } from "react-router";
import {
  ApiClientError,
  downloadInvoicePdf,
  downloadReceiptPdf,
  fetchInvoices,
  lastSeen,
  type Invoice,
  type Payment,
} from "../lib/api";
import {
  Chip,
  DownloadIcon,
  FOCUS,
  PAY_BUTTON,
  SECONDARY_BUTTON,
  invoiceNumber,
  invoiceTone,
} from "../components/ui";
import { formatCents, formatDate, formatPeriod, sentence } from "../lib/format";
import { saveBlob } from "../lib/download";

// Invoices are issued on April 30 of their billing year (the admin side uses the same rule).
const issueDate = (year: number) => formatDate(new Date(year, 4, 0));

/** What the client should know and do next about an invoice that isn't paid yet. */
function NextStep({ invoice }: { invoice: Invoice }) {
  const latest = invoice.submissions[0];
  if (latest?.status === "Pending") {
    return (
      <p className="text-[13px] leading-relaxed text-brand-text-muted">
        <span className="font-semibold text-brand-primary">
          We&apos;re checking your payment.
        </span>{" "}
        You sent reference{" "}
        <span className="whitespace-nowrap font-semibold text-brand-primary">
          {latest.referenceNumber}
        </span>{" "}
        on {formatDate(latest.submittedAt)}. This invoice shows as paid once
        it&apos;s confirmed.
      </p>
    );
  }
  if (latest?.status === "Rejected") {
    return (
      <div className="text-[13px] leading-relaxed">
        <p className="text-status-bad">
          <span className="font-semibold">
            We couldn&apos;t confirm your payment
          </span>{" "}
          with reference{" "}
          <span className="whitespace-nowrap font-semibold">
            {latest.referenceNumber}
          </span>
          , sent {formatDate(latest.submittedAt)}.
        </p>
        {latest.reviewNote ? (
          <p className="mt-2 rounded-lg border border-status-bad-line bg-status-bad-bg px-3 py-2 text-status-bad">
            <span className="font-semibold">Reason:</span>{" "}
            {sentence(latest.reviewNote)}
          </p>
        ) : null}
        <p className="mt-2 text-brand-text-muted">
          Check the reference number and the amount, then send the details
          again.
        </p>
      </div>
    );
  }
  return (
    <p className="text-[13px] leading-relaxed text-brand-text-muted">
      Pay with any of our payment methods, then send us the reference number and
      receipt.
    </p>
  );
}

type ReceiptProps = {
  onReceipt: (payment: Payment) => void;
  downloadingId: string | null;
};

/** Each confirmed payment with its receipt. */
function PaymentList({
  payments,
  onReceipt,
  downloadingId,
}: { payments: Payment[] } & ReceiptProps) {
  return (
    <ul className="divide-y divide-brand-border">
      {payments.map((payment) => (
        <li
          key={payment.id}
          className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-[13px]"
        >
          <span className="min-w-0 flex-1 text-brand-text-muted">
            <span className="font-semibold text-brand-primary">
              {formatDate(payment.receivedAt)}
            </span>
            {payment.referenceNumber ? (
              <>
                , reference{" "}
                <span className="break-all">{payment.referenceNumber}</span>
              </>
            ) : null}
          </span>
          <span className="tabular-nums-money font-semibold text-brand-primary">
            {formatCents(payment.amountCents)}
          </span>
          <button
            type="button"
            onClick={() => onReceipt(payment)}
            disabled={downloadingId === payment.id}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-brand-primary transition-colors hover:bg-brand-bg disabled:opacity-60 ${FOCUS}`}
          >
            <DownloadIcon />
            {downloadingId === payment.id
              ? "Preparing…"
              : `Receipt ${payment.receiptNumber}`}
          </button>
        </li>
      ))}
    </ul>
  );
}

function OpenInvoice({
  invoice,
  onDownload,
  downloading,
  ...receipts
}: {
  invoice: Invoice;
  onDownload: () => void;
  downloading: boolean;
} & ReceiptProps) {
  const status = invoiceTone(invoice);
  const items = invoice.items ?? [];
  const pending = invoice.submissions[0]?.status === "Pending";

  return (
    <article
      className="overflow-hidden rounded-2xl border border-brand-border bg-white"
      aria-labelledby={`inv-${invoice.id}`}
    >
      <div className="flex flex-col gap-4 px-6 pb-5 pt-6 sm:px-7 md:flex-row md:items-start md:justify-between md:gap-6">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h3
              id={`inv-${invoice.id}`}
              className="text-base font-bold text-brand-primary"
            >
              {formatPeriod(invoice.year, invoice.month)}
            </h3>
            <Chip tone={status.tone}>{status.label}</Chip>
          </div>
          <p className="mt-1 text-[13px] text-brand-text-muted">
            {invoiceNumber(invoice)}, issued {issueDate(invoice.year)}
          </p>
        </div>
        <div className="md:text-right">
          <div className="text-xs font-semibold text-brand-text-muted">
            {invoice.paidCents > 0 ? "Left to pay" : "Amount due"}
          </div>
          <div className="tabular-nums-money text-[26px] font-bold leading-tight text-brand-primary">
            {formatCents(invoice.balanceCents)}
          </div>
          {invoice.paidCents > 0 ? (
            <div className="tabular-nums-money text-xs text-brand-text-muted">
              {formatCents(invoice.paidCents)} of{" "}
              {formatCents(invoice.amountCents)} paid
            </div>
          ) : null}
        </div>
      </div>

      {items.length > 0 ? (
        <dl className="mx-6 border-t border-brand-border py-3 sm:mx-7">
          {items.map((item, idx) => (
            <div
              key={idx}
              className="flex items-baseline justify-between gap-6 py-1.5 text-[13px]"
            >
              <dt className="text-brand-text-muted">{item.label}</dt>
              {/* With one item the amount would only repeat the total above. */}
              {items.length > 1 ? (
                <dd className="tabular-nums-money shrink-0 font-semibold text-brand-primary">
                  {formatCents(item.amountCents)}
                </dd>
              ) : null}
            </div>
          ))}
        </dl>
      ) : null}

      {invoice.payments.length > 0 ? (
        <div className="mx-6 border-t border-brand-border pb-2 pt-3 sm:mx-7">
          <h4 className="text-xs font-semibold text-brand-text-muted">
            Payments received
          </h4>
          <PaymentList payments={invoice.payments} {...receipts} />
        </div>
      ) : null}

      <div className="flex flex-col gap-4 border-t border-brand-border bg-brand-bg/60 px-6 py-5 sm:px-7 md:flex-row md:items-center md:justify-between">
        <div className="max-w-[52ch]">
          <NextStep invoice={invoice} />
        </div>
        <div className="flex shrink-0 flex-wrap gap-2.5">
          <button
            type="button"
            onClick={onDownload}
            disabled={downloading}
            className={SECONDARY_BUTTON}
          >
            <DownloadIcon />
            {downloading ? "Preparing…" : "Download PDF"}
          </button>
          {pending ? null : (
            <Link to={`/pay?invoice=${invoice.id}`} className={PAY_BUTTON}>
              {invoice.submissions[0]?.status === "Rejected"
                ? "Send payment again"
                : "Pay this invoice"}
            </Link>
          )}
        </div>
      </div>
    </article>
  );
}

function PaidRow({
  invoice,
  onDownload,
  downloading,
  ...receipts
}: {
  invoice: Invoice;
  onDownload: () => void;
  downloading: boolean;
} & ReceiptProps) {
  const period = formatPeriod(invoice.year, invoice.month);
  return (
    <li className="px-6 py-4 sm:px-7">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 sm:flex-nowrap">
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold text-brand-primary">
            {period}
          </div>
          <div className="mt-0.5 text-xs text-brand-text-muted">
            {invoiceNumber(invoice)}
            {invoice.paidAt ? `, paid ${formatDate(invoice.paidAt)}` : ""}
          </div>
        </div>
        <span className="tabular-nums-money text-[13px] font-semibold text-brand-primary">
          {formatCents(invoice.amountCents)}
        </span>
        <Chip tone="paid">Paid</Chip>
        <button
          type="button"
          onClick={onDownload}
          disabled={downloading}
          aria-label={`Download the ${period} invoice`}
          className={`flex h-10 w-10 items-center justify-center rounded-lg text-brand-text-muted transition-colors hover:bg-brand-bg hover:text-brand-primary disabled:opacity-50 ${FOCUS}`}
        >
          <DownloadIcon />
        </button>
      </div>
      {invoice.payments.length > 0 ? (
        <div className="mt-2 border-t border-dashed border-brand-border">
          <PaymentList payments={invoice.payments} {...receipts} />
        </div>
      ) : null}
    </li>
  );
}

function Skeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden="true">
      <div className="h-48 animate-pulse rounded-2xl bg-white" />
      <div className="h-20 animate-pulse rounded-2xl bg-white/70" />
    </div>
  );
}

export default function Invoices() {
  const [invoices, setInvoices] = useState<Invoice[] | null>(
    () => lastSeen().invoices ?? null,
  );
  const [error, setError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchInvoices()
      .then((data) => !cancelled && setInvoices(data)) // newest first, from the server
      .catch(
        (err) =>
          !cancelled &&
          setError(
            err instanceof ApiClientError
              ? err.message
              : "We couldn't load your invoices. Please refresh the page.",
          ),
      );
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleDownload(invoice: Invoice) {
    setDownloadError(null);
    setDownloadingId(invoice.id);
    try {
      saveBlob(
        await downloadInvoicePdf(invoice.id),
        `${invoiceNumber(invoice)}.pdf`,
      );
    } catch (err) {
      setDownloadError(
        err instanceof ApiClientError
          ? err.message
          : "The PDF couldn't be downloaded. Please try again.",
      );
    } finally {
      setDownloadingId(null);
    }
  }

  async function handleReceipt(payment: Payment) {
    setDownloadError(null);
    setDownloadingId(payment.id);
    try {
      saveBlob(
        await downloadReceiptPdf(payment.id),
        `receipt-${payment.receiptNumber}.pdf`,
      );
    } catch (err) {
      setDownloadError(
        err instanceof ApiClientError
          ? err.message
          : "The receipt couldn't be downloaded. Please try again.",
      );
    } finally {
      setDownloadingId(null);
    }
  }

  const open = invoices?.filter((i) => i.status === "Unpaid") ?? [];
  const paid = invoices?.filter((i) => i.status === "Paid") ?? [];

  return (
    <>
      <h1 className="text-xl font-bold text-brand-primary">Invoices</h1>
      <p className="mt-1 max-w-[62ch] text-[13px] leading-relaxed text-brand-text-muted">
        One invoice a year for website maintenance and hosting, issued every
        April 30 for the twelve months ahead.
      </p>

      {downloadError ? (
        <p
          role="alert"
          className="mt-6 rounded-xl border border-status-bad-line bg-status-bad-bg px-4 py-3 text-[13px] text-status-bad"
        >
          {downloadError}
        </p>
      ) : null}

      <div className="mt-7">
        {error ? (
          <p
            role="alert"
            className="rounded-xl border border-status-bad-line bg-status-bad-bg px-4 py-3 text-[13px] text-status-bad"
          >
            {error}
          </p>
        ) : !invoices ? (
          <Skeleton />
        ) : invoices.length === 0 ? (
          <div className="anim-enter rounded-2xl border border-brand-border bg-white px-7 py-10 text-center">
            <h2 className="text-sm font-bold text-brand-primary">
              No invoices yet
            </h2>
            <p className="mx-auto mt-1 max-w-[44ch] text-[13px] text-brand-text-muted">
              Your first invoice appears here on April 30. You&apos;ll be able
              to pay it and download a copy from this page.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-9">
            <section aria-labelledby="open-heading" className="anim-enter">
              <h2
                id="open-heading"
                className="text-sm font-bold text-brand-primary"
              >
                To pay
              </h2>
              {open.length > 0 ? (
                <div className="mt-3 flex flex-col gap-4">
                  {open.map((invoice) => (
                    <OpenInvoice
                      key={invoice.id}
                      invoice={invoice}
                      downloading={downloadingId === invoice.id}
                      onDownload={() => handleDownload(invoice)}
                      onReceipt={handleReceipt}
                      downloadingId={downloadingId}
                    />
                  ))}
                </div>
              ) : (
                <p className="mt-3 rounded-2xl border border-brand-border bg-white px-6 py-5 text-[13px] text-brand-text-muted sm:px-7">
                  <span className="font-semibold text-status-ok">
                    You&apos;re all paid up.
                  </span>{" "}
                  Your next invoice is issued on April 30.
                </p>
              )}
            </section>

            {paid.length > 0 ? (
              <section
                aria-labelledby="paid-heading"
                className="anim-enter"
                style={{ "--i": 1 } as CSSProperties}
              >
                <h2
                  id="paid-heading"
                  className="text-sm font-bold text-brand-primary"
                >
                  Paid
                </h2>
                <ul className="mt-3 divide-y divide-brand-border overflow-hidden rounded-2xl border border-brand-border bg-white">
                  {paid.map((invoice) => (
                    <PaidRow
                      key={invoice.id}
                      invoice={invoice}
                      downloading={downloadingId === invoice.id}
                      onDownload={() => handleDownload(invoice)}
                      onReceipt={handleReceipt}
                      downloadingId={downloadingId}
                    />
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        )}
      </div>
    </>
  );
}
