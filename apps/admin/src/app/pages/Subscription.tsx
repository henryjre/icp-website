import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { Link } from "react-router";
import { useAuth } from "../lib/authContext";
import {
  ApiClientError,
  fetchBillingOverview,
  fetchInvoices,
  fetchSubscription,
  fetchSubscriptionHistory,
  updateSubscription,
  type Invoice,
  type LineItem,
  type SubscriptionConfig,
  type SubscriptionHistoryEntry,
} from "../lib/api";
import { formatCents } from "./Overview";
import { FIELD_BARE, FOCUS, PRIMARY_BUTTON, SECONDARY_BUTTON } from "../components/ui";

const FIRST_BILLING_YEAR = 2026;
const MONTHS = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"];

// One line: the client judges the total, not each part. Same wording as the default in the subscription_default_line_item migration.
const DEFAULT_LABEL = "Annual Website Maintenance and Hosting";
const STARTING_ROWS: Omit<Row, "key">[] = [{ label: DEFAULT_LABEL, amount: "" }];

const longDate = new Intl.DateTimeFormat("en-PH", { year: "numeric", month: "long", day: "numeric" });
const shortDate = new Intl.DateTimeFormat("en-PH", { year: "numeric", month: "short", day: "numeric" });

interface Row {
  key: number;
  label: string;
  amount: string;
}

let rowKey = 0;
const toRows = (rows: Omit<Row, "key">[]): Row[] => rows.map((row) => ({ ...row, key: (rowKey += 1) }));

/** Pesos as typed ("18,000" or "18000.50") to cents, or null when it isn't a positive amount. */
function parseCents(value: string): number | null {
  const pesos = Number(value.replace(/[,\s₱]/g, ""));
  return value.trim() && Number.isFinite(pesos) && pesos > 0 ? Math.round(pesos * 100) : null;
}

const yearSpan = (year: number) => `${year}–${String(year + 1).slice(2)}`;
const periodText = (year: number) => `April ${year} – March ${year + 1}`;
const issueDate = (year: number) => new Date(year, 4, 0); // April 30

// The billing year (April to March) that today falls in.
function currentBillingYear(now: Date): number {
  return now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
}

function percentChange(from: number, to: number): string {
  if (from === to) return "no change";
  const pct = ((to - from) / from) * 100;
  const rounded = Math.abs(pct) < 10 ? pct.toFixed(1) : pct.toFixed(0);
  return `${pct > 0 ? "+" : ""}${rounded}%`;
}

/** What saving `newCents` will do, in one sentence the admin reads before confirming. */
function effectSentence(newCents: number, currentCents: number | null, invoices: Invoice[], now: Date): string {
  const year = Math.max(currentBillingYear(now), FIRST_BILLING_YEAR);
  const thisYearInvoice = invoices.find((invoice) => invoice.year === year);
  const due = issueDate(year) <= now;

  if (!thisYearInvoice && due) {
    return `Saving issues the ${periodText(year)} invoice for ${formatCents(newCents)} right away.`;
  }
  if (!thisYearInvoice) {
    return `The ${longDate.format(issueDate(year))} invoice will be ${formatCents(newCents)}.`;
  }
  const next = longDate.format(issueDate(year + 1));
  const stays = `The ${yearSpan(year)} invoice stays ${formatCents(thisYearInvoice.amountCents)}.`;
  return currentCents === null
    ? `${stays} The ${next} invoice will be ${formatCents(newCents)}.`
    : `${stays} From the ${next} invoice: ${formatCents(currentCents)} → ${formatCents(newCents)} (${percentChange(currentCents, newCents)}).`;
}

function LineItems({ items, totalCents }: { items: LineItem[]; totalCents: number }) {
  return (
    <dl className="divide-y divide-brand-border text-sm">
      {items.map((item, idx) => (
        <div key={idx} className="flex items-baseline justify-between gap-4 py-2.5">
          <dt className="text-brand-text-muted">{item.label}</dt>
          <dd className="tabular-nums-money font-semibold text-brand-primary">{formatCents(item.amountCents)}</dd>
        </div>
      ))}
      <div className="flex items-baseline justify-between gap-4 pt-3">
        <dt className="font-bold text-brand-primary">Total per year</dt>
        <dd className="tabular-nums-money font-bold text-brand-primary">{formatCents(totalCents)}</dd>
      </div>
    </dl>
  );
}

function YearProgress({ invoices, nextBillingDate, now }: { invoices: Invoice[]; nextBillingDate: string | null; now: Date }) {
  const year = currentBillingYear(now);
  if (year < FIRST_BILLING_YEAR) return null;

  const monthIndex = (now.getFullYear() - year) * 12 + now.getMonth() - 3; // 0 = April
  const invoice = invoices.find((i) => i.year === year);
  const next = nextBillingDate ? new Date(nextBillingDate) : issueDate(year + 1);
  const daysToNext = Math.max(0, Math.ceil((next.getTime() - now.getTime()) / 86_400_000));

  return (
    <div className="border-t border-brand-border px-6 py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-[13px] font-bold text-brand-primary">{periodText(year)}</h3>
        {invoice ? (
          <span className="flex items-center gap-2 text-xs">
            <span
              className={`rounded-full px-2 py-0.5 font-bold ${
                invoice.status === "Paid" ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"
              }`}
            >
              {invoice.status === "Paid" ? "Paid" : "Unpaid"}
            </span>
            <Link to="/invoices" className={`inline-flex min-h-6 items-center rounded font-semibold text-brand-primary underline underline-offset-2 decoration-brand-primary/30 hover:decoration-brand-primary ${FOCUS}`}>
              {formatCents(invoice.amountCents)} invoice
              {invoice.paidAt ? `, paid ${shortDate.format(new Date(invoice.paidAt))}` : ""}
            </Link>
          </span>
        ) : (
          <span className="text-xs text-brand-text-muted">Not invoiced yet</span>
        )}
      </div>

      <div
        role="img"
        aria-label={`Month ${monthIndex + 1} of 12 in the ${yearSpan(year)} billing year`}
        className="mt-3.5"
      >
        {/* Two identical rows of rounded month pills: empty ones behind, filled ones in front. The front row is
            revealed in one sweep from April that stops at the end of the current month. */}
        <div className="relative h-2">
          <div className="absolute inset-0 grid grid-cols-12 gap-1">
            {MONTHS.map((_, idx) => (
              <span key={idx} className="rounded-full bg-brand-bg ring-1 ring-inset ring-brand-border" />
            ))}
          </div>
          <div
            className="anim-reveal absolute inset-0 grid grid-cols-12 gap-1"
            style={{ "--rest": `${((11 - monthIndex) / 12) * 100}%` } as CSSProperties}
          >
            {MONTHS.map((_, idx) =>
              idx <= monthIndex ? (
                <span key={idx} className={`rounded-full ${idx === monthIndex ? "bg-brand-primary" : "bg-brand-secondary"}`} />
              ) : (
                <span key={idx} />
              ),
            )}
          </div>
        </div>
        <div className="mt-1.5 grid grid-cols-12 gap-1" aria-hidden="true">
          {MONTHS.map((name, idx) => (
            <span key={idx} className={`text-center text-[11px] font-semibold ${idx === monthIndex ? "text-brand-primary" : "text-slate-500"}`}>
              {name}
            </span>
          ))}
        </div>
      </div>

      <p className="mt-3 text-[13px] text-brand-text-muted">
        Next invoice on <span className="font-semibold text-brand-primary">{longDate.format(next)}</span>, in {daysToNext}{" "}
        {daysToNext === 1 ? "day" : "days"}.
      </p>
    </div>
  );
}

function History({ entries }: { entries: SubscriptionHistoryEntry[] }) {
  return (
    <section aria-labelledby="historyHeading">
      <h2 id="historyHeading" className="mb-3 text-[13px] font-bold text-brand-primary">
        Price history
      </h2>
      {entries.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-brand-border bg-white/60 px-5 py-4 text-[13px] text-brand-text-muted">
          Every price you set is kept here, with the invoices it was used for.
        </p>
      ) : (
        <ol className="space-y-2.5">
          {entries.map((entry, idx) => (
            <li key={entry.id} className="rounded-2xl border border-brand-border bg-white px-5 py-4">
              <div className="flex items-baseline justify-between gap-3">
                <span className="tabular-nums-money text-sm font-bold text-brand-primary">{formatCents(entry.amountCents)}</span>
                {idx === 0 ? (
                  <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-brand-primary">Current</span>
                ) : null}
              </div>
              <p className="mt-1 text-xs text-brand-text-muted">Set {longDate.format(new Date(entry.effectiveFrom))}</p>
              <p className="mt-0.5 text-xs text-brand-text-muted">
                {entry.invoiceYears.length > 0
                  ? `Billed for ${entry.invoiceYears.map(yearSpan).join(", ")}`
                  : "No invoice at this price"}
              </p>
              {entry.items ? (
                <ul className="mt-2.5 space-y-1 border-t border-brand-border pt-2.5 text-xs">
                  {entry.items.map((item, i) => (
                    <li key={i} className="flex justify-between gap-3">
                      <span className="text-brand-text-muted">{item.label}</span>
                      <span className="tabular-nums-money text-brand-primary">{formatCents(item.amountCents)}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

interface PageData {
  subscription: SubscriptionConfig;
  history: SubscriptionHistoryEntry[];
  invoices: Invoice[];
  nextBillingDate: string | null;
}

export default function Subscription() {
  const { token } = useAuth();
  const [data, setData] = useState<PageData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [editing, setEditing] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const firstFieldRef = useRef<HTMLInputElement>(null);

  const now = new Date();

  async function load() {
    if (!token) return;
    try {
      const [subscription, history, invoices, overview] = await Promise.all([
        fetchSubscription(token),
        fetchSubscriptionHistory(token),
        fetchInvoices(token),
        fetchBillingOverview(token).catch(() => null), // the next-invoice date is a nicety; don't fail the page on it
      ]);
      setData({ subscription, history: history.items, invoices: invoices.items, nextBillingDate: overview?.nextBillingDate ?? null });
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof ApiClientError ? err.message : "Failed to load the subscription.");
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const current = data?.subscription;
  const isSetup = current?.amountCents === null;
  const showEditor = isSetup || editing;

  useEffect(() => {
    if (editing) firstFieldRef.current?.focus();
  }, [editing]);

  function startEditing() {
    const items = current?.items ?? (current?.amountCents ? [{ label: DEFAULT_LABEL, amountCents: current.amountCents }] : []);
    setRows(toRows(items.map((item) => ({ label: item.label, amount: String(item.amountCents / 100) }))));
    setSavedMessage(null);
    setSaveError(null);
    setShowErrors(false);
    setConfirming(false);
    setEditing(true);
  }

  useEffect(() => {
    if (isSetup && rows.length === 0) setRows(toRows(STARTING_ROWS));
  }, [isSetup, rows.length]);

  function cancelEditing() {
    setEditing(false);
    setConfirming(false);
    setSaveError(null);
  }

  const updateRow = (key: number, patch: Partial<Row>) => {
    setConfirming(false);
    setRows((list) => list.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  };

  const parsed = rows.map((row) => ({ label: row.label.trim(), amountCents: parseCents(row.amount) }));
  const valid = parsed.length > 0 && parsed.every((row) => row.label && row.amountCents !== null);
  const totalCents = parsed.reduce((sum, row) => sum + (row.amountCents ?? 0), 0);
  const unchanged =
    !!current?.items &&
    current.items.length === parsed.length &&
    current.items.every((item, i) => item.label === parsed[i].label && item.amountCents === parsed[i].amountCents);
  const effect = data && valid ? effectSentence(totalCents, current?.amountCents ?? null, data.invoices, now) : null;

  function handleReview(event: FormEvent) {
    event.preventDefault();
    setShowErrors(true);
    if (valid && !unchanged) setConfirming(true);
  }

  async function handleSave() {
    if (!token || !valid || !effect) return;
    setSaving(true);
    setSaveError(null);
    try {
      await updateSubscription(token, parsed as LineItem[]);
      setSavedMessage(`New price saved. ${effect}`);
      setEditing(false);
      setConfirming(false);
      setRows([]);
      await load();
    } catch (err) {
      setSaveError(err instanceof ApiClientError ? err.message : "Failed to save the new price.");
    } finally {
      setSaving(false);
    }
  }

  const editor = (
    <form onSubmit={handleReview} noValidate className="anim-enter px-6 py-5">
      <div className="hidden grid-cols-[minmax(0,1fr)_170px_40px] gap-3 pb-1.5 text-xs font-semibold text-brand-text-muted sm:grid">
        <span>Line item</span>
        <span>Yearly amount</span>
      </div>
      <ul className="space-y-2.5">
        {rows.map((row, idx) => {
          const labelMissing = showErrors && !row.label.trim();
          const amountBad = showErrors && parseCents(row.amount) === null;
          return (
            <li key={row.key} className="grid grid-cols-[minmax(0,1fr)_40px] gap-x-3 gap-y-2 sm:grid-cols-[minmax(0,1fr)_170px_40px]">
              <label className="col-start-1 sm:col-auto">
                <span className="sr-only">Line item {idx + 1}</span>
                <input
                  ref={idx === 0 ? firstFieldRef : undefined}
                  value={row.label}
                  onChange={(e) => updateRow(row.key, { label: e.target.value })}
                  placeholder="What this covers"
                  maxLength={120}
                  aria-invalid={labelMissing}
                  className={`${FIELD_BARE} ${labelMissing ? "border-red-400" : ""}`}
                />
              </label>
              <label className="relative col-start-1 row-start-2 sm:col-auto sm:row-auto">
                <span className="sr-only">Yearly amount for line item {idx + 1}</span>
                <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-slate-500" aria-hidden="true">
                  ₱
                </span>
                <input
                  value={row.amount}
                  onChange={(e) => updateRow(row.key, { amount: e.target.value })}
                  inputMode="decimal"
                  placeholder="0.00"
                  aria-invalid={amountBad}
                  className={`${FIELD_BARE} tabular-nums-money pl-7 text-right ${amountBad ? "border-red-400" : ""}`}
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  setConfirming(false);
                  setRows((list) => list.filter((r) => r.key !== row.key));
                }}
                disabled={rows.length === 1}
                aria-label={`Remove ${row.label.trim() || `line item ${idx + 1}`}`}
                className={`col-start-2 row-start-1 flex h-10 w-10 items-center justify-center self-center rounded-lg text-slate-500 transition-colors hover:bg-red-50 hover:text-red-700 disabled:invisible sm:col-auto sm:row-auto ${FOCUS}`}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} aria-hidden="true">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            </li>
          );
        })}
      </ul>

      <button
        type="button"
        onClick={() => {
          setConfirming(false);
          setRows((list) => [...list, ...toRows([{ label: "", amount: "" }])]);
        }}
        disabled={rows.length >= 20}
        className={`mt-3 inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-[13px] font-semibold text-brand-primary transition-colors hover:bg-brand-bg disabled:opacity-50 ${FOCUS}`}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} aria-hidden="true">
          <path d="M12 5v14M5 12h14" />
        </svg>
        Add line item
      </button>

      <div className="mt-4 flex items-baseline justify-between gap-4 border-t border-brand-border pt-4">
        <span className="text-sm font-bold text-brand-primary">Total per year</span>
        <span className="tabular-nums-money text-lg font-bold text-brand-primary">{formatCents(totalCents)}</span>
      </div>

      <p aria-live="polite" className="mt-2 min-h-5 text-[13px] leading-relaxed text-brand-text-muted">
        {showErrors && !valid
          ? "Every line needs a description and an amount above zero."
          : unchanged
            ? "This is the current price."
            : confirming
              ? null
              : effect}
      </p>

      {saveError ? (
        <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {saveError}
        </p>
      ) : null}

      {confirming && effect ? (
        <div className="anim-enter mt-4 rounded-xl border border-brand-primary/25 bg-sky-50/60 p-4">
          <p className="text-[13px] leading-relaxed text-brand-primary">
            <span className="font-bold">Save {formatCents(totalCents)} a year?</span> {effect}
          </p>
          <div className="mt-3 flex flex-wrap gap-2.5">
            <button type="button" onClick={handleSave} disabled={saving} className={PRIMARY_BUTTON}>
              {saving ? "Saving…" : "Save price"}
            </button>
            <button type="button" onClick={() => setConfirming(false)} disabled={saving} className={SECONDARY_BUTTON}>
              Back to editing
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2.5">
          <button type="submit" disabled={unchanged} className={PRIMARY_BUTTON}>
            Review change
          </button>
          {!isSetup ? (
            <button type="button" onClick={cancelEditing} className={SECONDARY_BUTTON}>
              Cancel
            </button>
          ) : null}
        </div>
      )}
    </form>
  );

  return (
    <>
        <h1 className="text-xl font-bold text-brand-primary">Subscription</h1>
        <p className="mt-1 max-w-[62ch] text-[13px] leading-relaxed text-brand-text-muted">
          What ICP-FNET Engineering pays each year. An invoice is issued every April 30 for the April to March year
          ahead, at the price in force that day.
        </p>

        {loadError ? (
          <p role="alert" className="mt-7 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {loadError}
          </p>
        ) : !data ? (
          <div className="mt-7 grid gap-7 xl:grid-cols-[minmax(0,1fr)_340px]" aria-hidden="true">
            <div className="h-[320px] animate-pulse rounded-2xl border border-brand-border bg-white/70" />
            <div className="h-[160px] animate-pulse rounded-2xl border border-brand-border bg-white/70" />
          </div>
        ) : (
          <div className="anim-enter mt-7 grid grid-cols-[minmax(0,1fr)] items-start gap-7 xl:grid-cols-[minmax(0,1fr)_340px]">
            <section aria-labelledby="planHeading" className="flex flex-col gap-3">
              {savedMessage ? (
                <p role="status" className="anim-enter rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-3.5 text-[13px] leading-relaxed text-emerald-800">
                  {savedMessage}
                </p>
              ) : null}

              <div className="overflow-hidden rounded-2xl border border-brand-border bg-white">
                <div className="flex flex-wrap items-start justify-between gap-4 px-6 pt-5">
                  <div>
                    <h2 id="planHeading" className="text-sm font-bold text-brand-primary">
                      {isSetup ? "Set the yearly price" : editing ? "Change the yearly price" : "Yearly price"}
                    </h2>
                    {isSetup ? (
                      <p className="mt-1 max-w-[56ch] text-[13px] leading-relaxed text-brand-text-muted">
                        No price is set, so no invoice has been issued. List what the subscription covers; the client
                        sees each line on their invoice.
                      </p>
                    ) : !editing && current?.amountCents !== null && current ? (
                      <p className="mt-1.5 flex items-baseline gap-1.5">
                        <span className="tabular-nums-money text-[28px] font-bold leading-none text-brand-primary">
                          {formatCents(current.amountCents)}
                        </span>
                        <span className="text-sm text-brand-text-muted">a year</span>
                      </p>
                    ) : null}
                  </div>
                  {!showEditor ? (
                    <button type="button" onClick={startEditing} className={SECONDARY_BUTTON}>
                      Change price
                    </button>
                  ) : null}
                </div>

                {showEditor ? (
                  editor
                ) : current && current.amountCents !== null ? (
                  <>
                    <div className="px-6 pb-5 pt-3">
                      <LineItems
                        items={current.items ?? [{ label: DEFAULT_LABEL, amountCents: current.amountCents }]}
                        totalCents={current.amountCents}
                      />
                    </div>
                    <YearProgress invoices={data.invoices} nextBillingDate={data.nextBillingDate} now={now} />
                  </>
                ) : null}
              </div>
            </section>

            <History entries={data.history} />
          </div>
        )}
    </>
  );
}
