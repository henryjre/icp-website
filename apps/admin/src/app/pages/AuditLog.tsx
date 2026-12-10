import { useEffect, useState, type CSSProperties } from "react";
import { useAuth } from "../lib/authContext";
import { ApiClientError, fetchAuditLog, type BillingAuditLogEntry } from "../lib/api";
import { FOCUS } from "../components/ui";

type Category = "payments" | "invoices" | "subscription" | "methods" | "site";

const CATEGORIES: Record<Category, { name: string; tint: string; glyph: string }> = {
  payments: { name: "Payments", tint: "bg-emerald-50 text-emerald-800", glyph: "M3 7h18v10H3zM3 11h18M7 15h3" },
  invoices: { name: "Invoices", tint: "bg-sky-50 text-brand-primary", glyph: "M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6" },
  subscription: { name: "Subscription", tint: "bg-indigo-50 text-indigo-800", glyph: "M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4" },
  methods: { name: "Payment methods", tint: "bg-amber-50 text-amber-900", glyph: "M3 10l9-6 9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 21h18" },
  site: { name: "Site access", tint: "bg-red-50 text-red-800", glyph: "M12 3l8 4v5c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V7z" },
};

// What each recorded action means, in words. Unknown actions fall back to the raw name so nothing is hidden.
const ACTIONS: Record<string, { title: string; category: Category }> = {
  "payment.submitted": { title: "Client reported a payment", category: "payments" },
  "payment.approved": { title: "Payment approved", category: "payments" },
  "payment.rejected": { title: "Payment rejected", category: "payments" },
  "invoice.marked_paid": { title: "Invoice marked paid manually", category: "invoices" },
  "invoice.items_updated": { title: "Invoice line items changed", category: "invoices" },
  "subscription.amount_changed": { title: "Yearly price changed", category: "subscription" },
  "payment_method.created": { title: "Payment method added", category: "methods" },
  "payment_method.updated": { title: "Payment method edited", category: "methods" },
  "payment_method.deleted": { title: "Payment method removed", category: "methods" },
  "site_access.blocked": { title: "Production site blocked", category: "site" },
  "site_access.unblocked": { title: "Production site restored", category: "site" },
};

export function describe(action: string): { title: string; category: Category | null } {
  return ACTIONS[action] ?? { title: action, category: null };
}

const timeFormat = new Intl.DateTimeFormat("en-PH", { hour: "numeric", minute: "2-digit" });
const dayFormat = new Intl.DateTimeFormat("en-PH", { weekday: "long", month: "long", day: "numeric", year: "numeric" });

function dayLabel(date: Date, now: Date): string {
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(date)) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return dayFormat.format(date);
}

function groupByDay(entries: BillingAuditLogEntry[]): { label: string; entries: BillingAuditLogEntry[] }[] {
  const now = new Date();
  const groups: { label: string; entries: BillingAuditLogEntry[] }[] = [];
  for (const entry of entries) {
    const label = dayLabel(new Date(entry.occurredAt), now);
    const last = groups[groups.length - 1];
    if (last?.label === label) last.entries.push(entry);
    else groups.push({ label, entries: [entry] });
  }
  return groups;
}

export function Glyph({ category }: { category: Category | null }) {
  const meta = category ? CATEGORIES[category] : null;
  return (
    <span
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${meta?.tint ?? "bg-slate-100 text-slate-600"}`}
      aria-hidden="true"
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
        <path d={meta?.glyph ?? "M12 8v4M12 16h.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z"} />
      </svg>
    </span>
  );
}

export default function AuditLog() {
  const { token } = useAuth();
  const [entries, setEntries] = useState<BillingAuditLogEntry[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Category | "all">("all");

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    fetchAuditLog(token)
      .then((page) => {
        if (cancelled) return;
        setEntries(page.items);
        setHasMore(page.hasMore);
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiClientError ? err.message : "Failed to load the audit log.");
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function loadOlder() {
    if (!token || !entries?.length) return;
    setLoadingMore(true);
    try {
      const page = await fetchAuditLog(token, entries[entries.length - 1].occurredAt);
      setEntries([...entries, ...page.items]);
      setHasMore(page.hasMore);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load older entries.");
    } finally {
      setLoadingMore(false);
    }
  }

  const visible = entries?.filter((entry) => filter === "all" || describe(entry.action).category === filter) ?? [];
  const counts = new Map<Category | "all", number>([["all", entries?.length ?? 0]]);
  for (const entry of entries ?? []) {
    const category = describe(entry.action).category;
    if (category) counts.set(category, (counts.get(category) ?? 0) + 1);
  }
  const filters = (Object.keys(CATEGORIES) as Category[]).filter((category) => counts.has(category));

  return (
    <>
        <h1 className="text-xl font-bold text-brand-primary">Audit log</h1>
        <p className="mt-1 max-w-[62ch] text-[13px] leading-relaxed text-brand-text-muted">
          Every billing change, newest first: prices, payment methods, payment reviews and site access.
        </p>

        {error && !entries ? (
          <p role="alert" className="mt-7 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {error}
          </p>
        ) : !entries ? (
          <div className="mt-7 space-y-2.5" aria-hidden="true">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-[64px] animate-pulse rounded-2xl border border-brand-border bg-white/70" />
            ))}
          </div>
        ) : entries.length === 0 ? (
          <p className="mt-7 rounded-2xl border border-dashed border-brand-border bg-white/60 px-5 py-6 text-[13px] text-brand-text-muted">
            Nothing recorded yet. Changes to the price, payment methods, payments and site access will show up here.
          </p>
        ) : (
          <>
          <div className="mt-6 grid grid-cols-[minmax(0,1fr)] items-start gap-6 xl:grid-cols-[minmax(0,1fr)_260px] xl:gap-8">
            {filters.length > 1 ? (
              <nav aria-label="Filter entries" className="xl:sticky xl:top-8 xl:order-2">
                <h2 className="mb-2.5 hidden text-[13px] font-bold text-brand-primary xl:block">Show</h2>
                <div className="flex flex-wrap gap-2 xl:flex-col xl:gap-1 xl:rounded-2xl xl:border xl:border-brand-border xl:bg-white xl:p-2">
                  {(["all", ...filters] as const).map((key) => {
                    const active = filter === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setFilter(key)}
                        className={`flex min-h-9 items-center justify-between gap-3 rounded-full border px-3.5 text-[13px] font-semibold transition-colors xl:rounded-lg xl:border-transparent ${FOCUS} ${
                          active
                            ? "border-brand-primary bg-brand-primary text-white"
                            : "border-brand-border bg-white text-brand-primary hover:border-brand-primary/40 xl:hover:border-transparent xl:hover:bg-brand-bg"
                        }`}
                      >
                        {key === "all" ? "All" : CATEGORIES[key].name}
                        <span className={`tabular-nums-money text-xs ${active ? "text-white/80" : "text-brand-text-muted"}`}>{counts.get(key)}</span>
                      </button>
                    );
                  })}
                </div>
                {hasMore ? (
                  <p className="mt-2 hidden px-1 text-xs leading-relaxed text-brand-text-muted xl:block">Counts cover the entries loaded so far.</p>
                ) : null}
              </nav>
            ) : null}

            <div className="flex min-w-0 flex-col gap-6">
              {visible.length === 0 ? (
                <p className="text-[13px] text-brand-text-muted">
                  Nothing in this category among the entries loaded{hasMore ? "; older ones may have some" : ""}.
                </p>
              ) : (
                groupByDay(visible).map((group, groupIdx) => (
                  <section
                    key={`${filter}-${group.label}`}
                    aria-label={group.label}
                    className="anim-enter"
                    style={{ "--i": Math.min(groupIdx, 4) } as CSSProperties}
                  >
                    <h2 className="mb-2.5 text-[13px] font-bold text-brand-primary">{group.label}</h2>
                    <ol className="overflow-hidden rounded-2xl border border-brand-border bg-white">
                      {group.entries.map((entry) => {
                        const { title, category } = describe(entry.action);
                        const at = new Date(entry.occurredAt);
                        return (
                          <li key={entry.id} className="flex items-start gap-3.5 border-b border-brand-border px-5 py-3.5 last:border-b-0">
                            <Glyph category={category} />
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-semibold text-brand-primary">{title}</p>
                              {entry.details ? <p className="mt-0.5 text-[13px] leading-relaxed text-brand-text-muted">{entry.details}</p> : null}
                            </div>
                            <time dateTime={entry.occurredAt} className="tabular-nums-money shrink-0 pt-0.5 text-xs text-brand-text-muted">
                              {timeFormat.format(at)}
                            </time>
                          </li>
                        );
                      })}
                    </ol>
                  </section>
                ))
              )}

              {error ? (
                <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                  {error}
                </p>
              ) : null}

              {hasMore ? (
                <button
                  type="button"
                  onClick={loadOlder}
                  disabled={loadingMore}
                  className={`mx-auto inline-flex min-h-10 items-center rounded-lg border border-brand-border bg-white px-5 text-sm font-semibold text-brand-primary transition-colors hover:border-brand-primary/40 disabled:opacity-60 ${FOCUS}`}
                >
                  {loadingMore ? "Loading…" : "Show older entries"}
                </button>
              ) : null}
            </div>
          </div>
          </>
        )}
    </>
  );
}
