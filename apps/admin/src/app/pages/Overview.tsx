import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import {
  fetchAuditLog,
  fetchBillingOverview,
  fetchDoStats,
  fetchInvoices,
  fetchSiteAccessStatus,
  fetchSubmissions,
  fetchSubscription,
  type BillingAuditLogEntry,
  type BillingOverview,
  type DoStats,
  type Invoice,
} from "../lib/api";
import { useAuth } from "../lib/authContext";
import { describe, Glyph } from "./AuditLog";
import { Chip, FOCUS, invoiceTone, LINK, PRIMARY_BUTTON } from "../components/ui";

const currencyFormatter = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" });

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function formatCents(cents: number): string {
  return currencyFormatter.format(cents / 100);
}

// A billing period is the 12 months from year/month: "April 2026 – March 2027".
export function formatPeriod(year: number, month: number): string {
  const name = (m: number) => MONTH_NAMES[m - 1] ?? String(m);
  return month === 1 ? `${name(1)} – ${name(12)} ${year}` : `${name(month)} ${year} – ${name(month - 1)} ${year + 1}`;
}

const longDate = new Intl.DateTimeFormat("en-PH", { month: "long", day: "numeric", year: "numeric" });
const shortDate = new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", year: "numeric" });
const timeFormat = new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

const GB = 1024 ** 3;

interface Data {
  overview: BillingOverview | null;
  invoices: Invoice[] | null;
  pendingCount: number | null;
  priceCents: number | null | "failed"; // null: not set yet
  siteBlocked: boolean | null;
  stats: DoStats | null;
  activity: BillingAuditLogEntry[] | null;
}

function Card({ title, action, children, className = "" }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-brand-border bg-white p-6 ${className}`} aria-label={title}>
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-bold text-brand-primary">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** A card's placeholder while its own request is in flight; other cards don't wait for it. */
function Pending({ height = "h-24" }: { height?: string }) {
  return (
    <div className={`${height} animate-pulse rounded-xl bg-brand-bg`} role="status">
      <span className="sr-only">Loading</span>
    </div>
  );
}

function Unavailable({ what }: { what: string }) {
  return <p className="text-[13px] text-brand-text-muted">{what} couldn&apos;t be loaded. Refresh to try again.</p>;
}

function Meter({ label, used, total, detail }: { label: string; used: number; total: number; detail: string }) {
  const pct = total > 0 ? Math.min(100, (used / total) * 100) : 0;
  const high = pct >= 85;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-[13px]">
        <span className="font-semibold text-brand-primary">{label}</span>
        <span className={`tabular-nums-money ${high ? "font-bold text-amber-900" : "text-brand-text-muted"}`}>{pct.toFixed(0)}%</span>
      </div>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
        className="mt-1.5 h-2 overflow-hidden rounded-full bg-brand-bg ring-1 ring-inset ring-brand-border"
      >
        <div className={`anim-fill h-full rounded-full ${high ? "bg-amber-500" : "bg-brand-secondary"}`} style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-1 text-xs text-brand-text-muted">{detail}</p>
    </div>
  );
}

export default function Overview() {
  const { token } = useAuth();
  // A key is absent while its request runs, null when it failed. Each card renders as soon as its data lands.
  const [data, setData] = useState<Partial<Data>>({});

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    function track<T, K extends keyof Data>(key: K, request: Promise<T>, pick: (value: T) => Data[K], failed: Data[K]) {
      request
        .then((value) => !cancelled && setData((prev) => ({ ...prev, [key]: pick(value) })))
        .catch(() => !cancelled && setData((prev) => ({ ...prev, [key]: failed })));
    }
    track("overview", fetchBillingOverview(token), (v) => v, null);
    track("invoices", fetchInvoices(token), (v) => v.items, null);
    track("pendingCount", fetchSubmissions(token), (v) => v.items.filter((s) => s.status === "Pending").length, null);
    track("priceCents", fetchSubscription(token), (v) => v.amountCents, "failed");
    track("siteBlocked", fetchSiteAccessStatus(token), (v) => v.on, null);
    track("stats", fetchDoStats(token), (v) => v, null); // often the slowest; nothing else waits for it
    track("activity", fetchAuditLog(token), (v) => v.items.slice(0, 6), null);
    return () => {
      cancelled = true;
    };
  }, [token]);

  const now = new Date();
  const unpaid = data.invoices?.filter((invoice) => invoice.status === "Unpaid") ?? [];
  const latest = data.invoices?.[0] ?? null; // server sends newest first
  const nextInvoice = data.overview?.nextBillingDate ? new Date(data.overview.nextBillingDate) : null;
  const daysToNext = nextInvoice ? Math.max(0, Math.ceil((nextInvoice.getTime() - now.getTime()) / 86_400_000)) : null;

  // What the admin should act on, most urgent first.
  const attention: { text: string; to: string; cta: string }[] = [];
  if (data.pendingCount) {
    attention.push({
      text: `${data.pendingCount} ${data.pendingCount === 1 ? "payment is" : "payments are"} waiting for your review.`,
      to: "/invoices",
      cta: "Review",
    });
  }
  if (data.priceCents === null) {
    attention.push({ text: "No yearly price is set, so no invoice can be issued.", to: "/subscription", cta: "Set price" });
  }
  if (data.siteBlocked) {
    attention.push({ text: "The production site is blocked. Visitors can't reach it.", to: "/site-access", cta: "Manage" });
  }

  return (
    <>
        <h1 className="text-xl font-bold text-brand-primary">Overview</h1>
        <p className="mt-1 max-w-[62ch] text-[13px] leading-relaxed text-brand-text-muted">
          Billing for ICP-FNET Engineering, the production site and the server it runs on.
        </p>

        {(
          <div className="mt-7 flex flex-col gap-6">
            {attention.length > 0 ? (
              <ul className="flex flex-col gap-2" aria-label="Needs attention">
                {attention.map((item) => (
                  <li
                    key={item.to}
                    className="anim-enter flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300/60 bg-amber-50 px-5 py-3"
                  >
                    <p className="text-[13px] font-semibold text-amber-950">{item.text}</p>
                    <Link
                      to={item.to}
                      className={PRIMARY_BUTTON}
                    >
                      {item.cta}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : null}

            <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
              <div className="flex min-w-0 flex-col gap-6">
                <Card title="Billing" action={<Link to="/invoices" className={LINK}>All invoices</Link>}>
                  {!("overview" in data && "invoices" in data) ? (
                    <Pending height="h-40" />
                  ) : data.overview && data.invoices ? (
                    <div className="anim-enter">
                      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2">
                        <div>
                          <p className="text-xs text-brand-text-muted">Outstanding</p>
                          <p className="tabular-nums-money text-[32px] font-bold leading-tight text-brand-primary">
                            {formatCents(data.overview.outstandingBalanceCents)}
                          </p>
                          <p className="text-xs text-brand-text-muted">
                            {unpaid.length === 0
                              ? "Nothing unpaid."
                              : `${unpaid.length} unpaid ${unpaid.length === 1 ? "invoice" : "invoices"}`}
                          </p>
                        </div>
                        {latest ? (
                          <Link
                            to="/invoices"
                            className={`rounded-xl border border-brand-border px-4 py-2.5 transition-colors hover:border-brand-primary/40 ${FOCUS}`}
                          >
                            <span className="block text-xs text-brand-text-muted">{formatPeriod(latest.year, latest.month)}</span>
                            <span className="mt-0.5 flex items-center gap-2">
                              <span className="tabular-nums-money text-sm font-bold text-brand-primary">{formatCents(latest.amountCents)}</span>
                              <Chip tone={invoiceTone(latest).tone}>{invoiceTone(latest).label}</Chip>
                            </span>
                          </Link>
                        ) : null}
                      </div>

                      <dl className="mt-5 grid gap-4 border-t border-brand-border pt-4 text-[13px] sm:grid-cols-3">
                        <div>
                          <dt className="text-xs text-brand-text-muted">Next invoice</dt>
                          <dd className="font-semibold text-brand-primary">{nextInvoice ? longDate.format(nextInvoice) : "Not scheduled"}</dd>
                          {daysToNext !== null ? (
                            <dd className="text-xs text-brand-text-muted">
                              in {daysToNext} {daysToNext === 1 ? "day" : "days"}
                            </dd>
                          ) : null}
                        </div>
                        <div>
                          <dt className="text-xs text-brand-text-muted">Yearly price</dt>
                          <dd className="tabular-nums-money font-semibold text-brand-primary">
                            {typeof data.priceCents === "number" ? formatCents(data.priceCents) : data.priceCents === null ? "Not set" : data.priceCents === "failed" ? "Unavailable" : "…"}
                          </dd>
                          <dd>
                            <Link to="/subscription" className={LINK}>
                              Change
                            </Link>
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs text-brand-text-muted">Last payment</dt>
                          <dd className="font-semibold text-brand-primary">
                            {data.overview.lastPaymentReceivedAt ? shortDate.format(new Date(data.overview.lastPaymentReceivedAt)) : "None yet"}
                          </dd>
                        </div>
                      </dl>
                    </div>
                  ) : (
                    <Unavailable what="Billing" />
                  )}
                </Card>

                <Card title="Recent activity" action={<Link to="/audit-log" className={LINK}>Audit log</Link>}>
                  {!("activity" in data) ? (
                    <Pending height="h-48" />
                  ) : !data.activity ? (
                    <Unavailable what="Activity" />
                  ) : data.activity.length === 0 ? (
                    <p className="text-[13px] text-brand-text-muted">Nothing recorded yet.</p>
                  ) : (
                    <ol className="-my-2 divide-y divide-brand-border">
                      {data.activity.map((entry) => {
                        const { title, category } = describe(entry.action);
                        return (
                          <li key={entry.id} className="flex items-start gap-3 py-2.5">
                            <Glyph category={category} />
                            <div className="min-w-0 flex-1">
                              <p className="text-[13px] font-semibold text-brand-primary">{title}</p>
                              <p className="truncate text-xs text-brand-text-muted">{entry.details}</p>
                            </div>
                            <time dateTime={entry.occurredAt} className="shrink-0 pt-0.5 text-xs text-brand-text-muted">
                              {timeFormat.format(new Date(entry.occurredAt))}
                            </time>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                </Card>
              </div>

              <div className="flex min-w-0 flex-col gap-6">
                <Card title="Production site" action={<Link to="/site-access" className={LINK}>Manage</Link>}>
                  {!("siteBlocked" in data) ? (
                    <Pending height="h-11" />
                  ) : data.siteBlocked === null ? (
                    <Unavailable what="Site status" />
                  ) : (
                    <div className="flex items-center gap-3">
                      <span
                        className={`h-2.5 w-2.5 shrink-0 rounded-full ${data.siteBlocked ? "bg-red-600" : "bg-emerald-600"}`}
                        aria-hidden="true"
                      />
                      <div>
                        <p className="text-sm font-bold text-brand-primary">{data.siteBlocked ? "Blocked" : "Live"}</p>
                        <p className="text-xs text-brand-text-muted">
                          {data.siteBlocked ? "Visitors can't reach icpfnetengineering.com" : "icpfnetengineering.com is open to visitors"}
                        </p>
                      </div>
                    </div>
                  )}
                </Card>

                <Card title="Server">
                  {!("stats" in data) ? (
                    <Pending height="h-44" />
                  ) : !data.stats ? (
                    <Unavailable what="Server usage" />
                  ) : (
                    <div className="flex flex-col gap-4">
                      <Meter label="CPU" used={data.stats.cpuPercent} total={100} detail="Current load" />
                      <Meter
                        label="Memory"
                        used={data.stats.ramUsedBytes}
                        total={data.stats.ramTotalBytes}
                        detail={`${(data.stats.ramUsedBytes / GB).toFixed(1)} of ${(data.stats.ramTotalBytes / GB).toFixed(1)} GB`}
                      />
                      <Meter
                        label="Disk"
                        used={data.stats.diskUsedBytes}
                        total={data.stats.diskTotalBytes}
                        detail={`${(data.stats.diskUsedBytes / GB).toFixed(1)} of ${(data.stats.diskTotalBytes / GB).toFixed(0)} GB`}
                      />
                      <Meter
                        label="File storage"
                        used={data.stats.spacesUsedBytes}
                        total={data.stats.spacesIncludedBytes}
                        detail={`${(data.stats.spacesUsedBytes / GB).toFixed(2)} of ${(data.stats.spacesIncludedBytes / GB).toFixed(0)} GB included in the Spaces plan`}
                      />
                    </div>
                  )}
                </Card>
              </div>
            </div>
          </div>
        )}
    </>
  );
}
