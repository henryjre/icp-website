import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router";
import {
  ApiClientError,
  downloadStatementPdf,
  fetchBillingOverview,
  fetchDoStats,
  fetchInvoices,
  lastSeen,
  type BillingOverview,
  type DoStats,
  type Invoice,
} from "../lib/api";
import { Chip, DownloadIcon, FOCUS, PAY_BUTTON, invoiceNumber, invoiceTone } from "../components/ui";
import { formatCents, formatDate, formatPeriod, sentence } from "../lib/format";
import { saveBlob } from "../lib/download";

const FIRST_BILLING_YEAR = 2026;
const MONTHS = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"];
const LINK = `inline-flex min-h-6 items-center rounded text-xs font-semibold text-brand-primary underline decoration-brand-primary/30 underline-offset-2 hover:decoration-brand-primary ${FOCUS}`;

// A billing year runs April to March and is named after the year it starts in.
const billingYear = (now: Date) => (now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1);

function formatBytes(bytes: number): string {
  // One decimal, dropped when it's zero: "1.9 GB", "250 GB".
  return bytes >= 1024 ** 3 ? `${Number((bytes / 1024 ** 3).toFixed(1))} GB` : `${Math.round(bytes / 1024 ** 2)} MB`;
}

/** Each card loads on its own: undefined while loading, null when it failed. */
type Loaded<T> = T | null | undefined;

function Card({ title, aside, children, i }: { title: string; aside?: ReactNode; children: ReactNode; i: number }) {
  return (
    <section className="anim-enter rounded-2xl border border-brand-border bg-white px-6 py-6 sm:px-7" style={{ "--i": i } as CSSProperties}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-[15px] font-bold text-brand-primary">{title}</h2>
        {aside}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

const Pending = ({ h = "h-24" }: { h?: string }) => <div className={`${h} animate-pulse rounded-xl bg-brand-bg`} aria-hidden="true" />;

const failed = (what: string) => (
  <p className="text-[13px] text-brand-text-muted">{what} couldn&apos;t be loaded right now. Please refresh the page to try again.</p>
);

/** The top of the page: what's owed and the one thing to do about it, or that nothing is. */
function Balance({ overview, invoices }: { overview: BillingOverview; invoices: Invoice[] }) {
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const unpaid = invoices.filter((i) => i.status === "Unpaid").sort((a, b) => a.year - b.year || a.month - b.month);
  const awaiting = unpaid.filter((i) => i.submissions[0]?.status !== "Pending");
  const rejected = unpaid.find((i) => i.submissions[0]?.status === "Rejected");

  async function downloadStatement() {
    setDownloadError(null);
    setDownloading(true);
    try {
      saveBlob(await downloadStatementPdf(), "ICP-FNET-statement.pdf");
    } catch (err) {
      setDownloadError(err instanceof ApiClientError ? err.message : "The statement couldn't be downloaded. Please try again.");
    } finally {
      setDownloading(false);
    }
  }

  if (unpaid.length === 0) {
    return (
      <section className="anim-enter flex flex-wrap items-center gap-x-6 gap-y-4 rounded-2xl bg-brand-primary px-6 py-7 text-white sm:px-8">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/10 text-on-brand-ok" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-bold">You&apos;re all paid up</h2>
          <p className="mt-1 text-[13px] text-on-brand">
            Your next invoice is issued on {formatDate(overview.nextBillingDate)}.
            {overview.lastPaymentReceivedAt ? ` Last payment received ${formatDate(overview.lastPaymentReceivedAt)}.` : ""}
          </p>
        </div>
      </section>
    );
  }

  // What to say under the amount, by where the open invoices stand.
  const message =
    awaiting.length === 0
      ? "We're checking the payment you sent. Your invoice shows as paid once it's confirmed."
      : rejected
        ? (
            <>
              <span className="font-semibold text-white">We couldn&apos;t confirm your payment for {formatPeriod(rejected.year, rejected.month)}.</span>{" "}
              {rejected.submissions[0]?.reviewNote ? `Reason: ${sentence(rejected.submissions[0].reviewNote)} ` : ""}
              Check the details and send them again.
            </>
          )
        : unpaid.length === 1
          ? (
              <>
                For {formatPeriod(unpaid[0].year, unpaid[0].month)}, invoice <span className="whitespace-nowrap">{invoiceNumber(unpaid[0])}</span>.
                {unpaid[0].paidCents > 0 ? ` ${formatCents(unpaid[0].paidCents)} of ${formatCents(unpaid[0].amountCents)} paid so far.` : ""}
              </>
            )
          : `Across ${unpaid.length} invoices, starting ${formatPeriod(unpaid[0].year, unpaid[0].month)}.`;

  return (
    <section className="anim-enter rounded-2xl bg-brand-primary px-6 py-7 text-white sm:px-8" aria-labelledby="balance-heading">
      <h2 id="balance-heading" className="text-xs font-semibold text-on-brand-muted">
        Amount due
      </h2>
      <p className="tabular-nums-money mt-1 text-[40px] font-bold leading-none">{formatCents(overview.outstandingBalanceCents)}</p>
      {rejected && awaiting.length > 0 ? (
        <div role="status" className="mt-4 flex max-w-[64ch] items-start gap-3 rounded-xl border border-white/15 bg-white/10 px-4 py-3">
          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-on-brand-bad text-status-bad" aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round">
              <path d="M12 7v6M12 17h.01" />
            </svg>
          </span>
          <p className="text-[13px] leading-relaxed text-on-brand">{message}</p>
        </div>
      ) : (
        <p className="mt-3 max-w-[60ch] text-[13px] leading-relaxed text-on-brand">{message}</p>
      )}
      <div className="mt-6 flex flex-wrap items-center gap-3">
        {awaiting.length > 0 ? (
          <Link to={`/pay?invoice=${awaiting[0].id}`} className={`${PAY_BUTTON} focus-visible:ring-offset-brand-primary`}>
            {rejected ? "Send payment again" : "Pay now"}
          </Link>
        ) : null}
        <button
          type="button"
          onClick={downloadStatement}
          disabled={downloading}
          className={`inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/25 px-5 text-sm font-semibold text-white transition-colors hover:bg-white/10 disabled:opacity-60 ${FOCUS} focus-visible:ring-offset-brand-primary`}
        >
          <DownloadIcon />
          {downloading ? "Preparing…" : "Download statement"}
        </button>
      </div>
      {downloadError ? (
        <p role="alert" className="mt-3 text-[13px] text-on-brand-bad">
          {downloadError}
        </p>
      ) : null}
    </section>
  );
}

/** Where today falls in the April to March year the client has paid (or is paying) for. */
function ThisYear({ invoices, nextBillingDate }: { invoices: Invoice[]; nextBillingDate: string }) {
  const now = new Date();
  const year = billingYear(now);
  if (year < FIRST_BILLING_YEAR) {
    return <p className="text-[13px] text-brand-text-muted">Your first billing year starts in April {FIRST_BILLING_YEAR}.</p>;
  }

  const monthIndex = (now.getFullYear() - year) * 12 + now.getMonth() - 3; // 0 = April
  const invoice = invoices.find((i) => i.year === year);
  const days = Math.max(0, Math.ceil((new Date(nextBillingDate).getTime() - now.getTime()) / 86_400_000));
  const status = invoice ? invoiceTone(invoice) : null;

  return (
    <div className="@container">
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="text-[13px] font-semibold text-brand-primary">{formatPeriod(year, 4)}</span>
        {status ? <Chip tone={status.tone}>{status.label}</Chip> : null}
      </div>
      <div role="img" aria-label={`Month ${monthIndex + 1} of 12 in this billing year`} className="mt-4">
        {/* Empty month pills behind, filled ones in front, revealed in one sweep from April to this month. */}
        <div className="relative h-2">
          <div className="absolute inset-0 grid grid-cols-12 gap-1">
            {MONTHS.map((m) => (
              <span key={m} className="rounded-full bg-brand-bg ring-1 ring-inset ring-brand-border" />
            ))}
          </div>
          <div className="anim-reveal absolute inset-0 grid grid-cols-12 gap-1" style={{ "--rest": `${((11 - monthIndex) / 12) * 100}%` } as CSSProperties}>
            {MONTHS.map((m, idx) => (
              <span key={m} className={idx > monthIndex ? "" : `rounded-full ${idx === monthIndex ? "bg-brand-primary" : "bg-brand-secondary"}`} />
            ))}
          </div>
        </div>
        <div className="mt-1.5 grid grid-cols-12 gap-1" aria-hidden="true">
          {MONTHS.map((m, idx) => (
            <span key={m} className={`text-center text-[11px] font-semibold ${idx === monthIndex ? "text-brand-primary" : "text-brand-text-muted"}`}>
              {/* Every other label on narrow cards; the pills still count all twelve. */}
              <span className={idx % 2 === 1 && idx !== monthIndex ? "hidden @xs:inline" : ""}>{m}</span>
            </span>
          ))}
        </div>
      </div>
      <p className="mt-4 text-[13px] text-brand-text-muted">
        Next invoice on <span className="font-semibold text-brand-primary">{formatDate(nextBillingDate)}</span>, in {days} {days === 1 ? "day" : "days"}.
      </p>
    </div>
  );
}

function Meter({ label, percent, detail, i }: { label: string; percent: number; detail?: string; i: number }) {
  const value = Math.max(0, Math.min(100, Math.round(percent)));
  const tone = value >= 90 ? "bg-status-bad-strong" : value >= 75 ? "bg-status-warn-bg0" : "bg-brand-secondary";
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-[13px]">
        <span className="font-semibold text-brand-primary">{label}</span>
        <span className="tabular-nums-money text-brand-text-muted">
          {detail ? <span className="mr-2 text-xs">{detail}</span> : null}
          <span className="font-bold text-brand-primary">{value}%</span>
        </span>
      </div>
      <div
        className="mt-1.5 h-2 overflow-hidden rounded-full bg-brand-bg ring-1 ring-inset ring-brand-border"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value}
      >
        <div className={`anim-fill h-full rounded-full ${tone}`} style={{ width: `${value}%`, "--i": i } as CSSProperties} />
      </div>
    </div>
  );
}

function Server({ stats }: { stats: DoStats }) {
  return (
    <div className="flex flex-col gap-4">
      <Meter label="Processor" percent={stats.cpuPercent} i={0} />
      <Meter
        label="Memory"
        percent={(stats.ramUsedBytes / stats.ramTotalBytes) * 100}
        detail={`${formatBytes(stats.ramUsedBytes)} of ${formatBytes(stats.ramTotalBytes)}`}
        i={1}
      />
      <Meter
        label="Disk"
        percent={(stats.diskUsedBytes / stats.diskTotalBytes) * 100}
        detail={`${formatBytes(stats.diskUsedBytes)} of ${formatBytes(stats.diskTotalBytes)}`}
        i={2}
      />
      <Meter
        label="File storage"
        percent={(stats.spacesUsedBytes / stats.spacesIncludedBytes) * 100}
        detail={`${formatBytes(stats.spacesUsedBytes)} of ${formatBytes(stats.spacesIncludedBytes)} included`}
        i={3}
      />
      <p className="text-xs text-brand-text-muted">Usage refreshes every minute.</p>
    </div>
  );
}

function Recent({ invoices }: { invoices: Invoice[] }) {
  const recent = [...invoices].sort((a, b) => b.year - a.year || b.month - a.month).slice(0, 3);
  if (recent.length === 0) return <p className="text-[13px] text-brand-text-muted">Your first invoice is issued on April 30.</p>;
  return (
    <ul className="-mx-6 -mb-6 divide-y divide-brand-border border-t border-brand-border sm:-mx-7">
      {recent.map((invoice) => {
        const status = invoiceTone(invoice);
        return (
          <li key={invoice.id} className="flex flex-wrap items-center gap-x-5 gap-y-1 px-6 py-3.5 sm:px-7">
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-semibold text-brand-primary">{formatPeriod(invoice.year, invoice.month)}</div>
              <div className="text-xs text-brand-text-muted">
                {invoiceNumber(invoice)}
                {invoice.paidAt ? `, paid ${formatDate(invoice.paidAt)}` : ""}
              </div>
            </div>
            <span className="tabular-nums-money text-[13px] font-semibold text-brand-primary">
              {formatCents(invoice.status === "Paid" ? invoice.amountCents : invoice.balanceCents)}
            </span>
            <Chip tone={status.tone}>{status.label}</Chip>
          </li>
        );
      })}
    </ul>
  );
}

export default function Overview() {
  const [overview, setOverview] = useState<Loaded<BillingOverview>>(() => lastSeen().overview);
  const [invoices, setInvoices] = useState<Loaded<Invoice[]>>(() => lastSeen().invoices);
  const [stats, setStats] = useState<Loaded<DoStats>>(() => lastSeen().stats);

  useEffect(() => {
    let cancelled = false;
    fetchBillingOverview().then((v) => !cancelled && setOverview(v), () => !cancelled && setOverview(null));
    fetchInvoices().then((v) => !cancelled && setInvoices(v), () => !cancelled && setInvoices(null));
    fetchDoStats().then((v) => !cancelled && setStats(v), () => !cancelled && setStats(null));
    return () => {
      cancelled = true;
    };
  }, []);

  // The balance needs both the totals and the invoices; either failing is the page's one hard error.
  const balanceFailed = overview === null || invoices === null;

  return (
    <>
      <h1 className="text-xl font-bold text-brand-primary">Overview</h1>
      <p className="mt-1 text-[13px] text-brand-text-muted">Your website maintenance and hosting with ICP-FNET Engineering.</p>

      <div className="mt-7 flex flex-col gap-5">
        {balanceFailed ? (
          <p role="alert" className="rounded-xl border border-status-bad-line bg-status-bad-bg px-4 py-3 text-[13px] text-status-bad">
            We couldn&apos;t load your balance. Please refresh the page.
          </p>
        ) : overview && invoices ? (
          <Balance overview={overview} invoices={invoices} />
        ) : (
          <div className="h-44 animate-pulse rounded-2xl bg-brand-primary/15" aria-hidden="true" />
        )}

        <div className="@container">
          <div className="grid grid-cols-[minmax(0,1fr)] gap-5 @2xl:grid-cols-2">
            <Card title="This billing year" i={1}>
              {overview === undefined || invoices === undefined ? (
                <Pending />
              ) : overview && invoices ? (
                <ThisYear invoices={invoices} nextBillingDate={overview.nextBillingDate} />
              ) : (
                failed("The billing year")
              )}
            </Card>

            <Card title="Your server" i={2}>
              {stats === undefined ? <Pending h="h-32" /> : stats ? <Server stats={stats} /> : failed("Server usage")}
            </Card>
          </div>
        </div>

        <Card
          title="Recent invoices"
          i={3}
          aside={
            <Link to="/invoices" className={LINK}>
              All invoices
            </Link>
          }
        >
          {invoices === undefined ? <Pending h="h-20" /> : invoices ? <Recent invoices={invoices} /> : failed("Your invoices")}
        </Card>
      </div>
    </>
  );
}
