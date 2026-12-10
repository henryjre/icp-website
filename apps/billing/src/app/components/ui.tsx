// Shared building blocks for the billing pages, so a change to a button or a status colour lands everywhere at once.
import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import type { Invoice } from "../lib/api";

export const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary focus-visible:ring-offset-2";

/** The one action that moves money: gold, so it reads as the next step on any page. */
export const PAY_BUTTON = `inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-gold px-6 text-sm font-bold text-brand-primary transition-colors hover:bg-brand-gold-hover disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS}`;
export const SECONDARY_BUTTON = `inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-brand-border bg-white px-5 text-sm font-semibold text-brand-primary transition-colors hover:border-brand-primary/40 disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS}`;

/** Text inputs; the label above carries the name. */
export const FIELD =
  "mt-1.5 block min-h-11 w-full rounded-lg border border-brand-border bg-white px-3 text-sm text-brand-primary placeholder:text-brand-text-muted transition-colors focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/20";

export type Tone = "paid" | "unpaid" | "review" | "rejected";

const TONES: Record<Tone, string> = {
  paid: "bg-status-ok-bg text-status-ok",
  unpaid: "bg-status-warn-bg text-status-warn",
  review: "bg-status-info-bg text-brand-primary",
  rejected: "bg-status-bad-bg text-status-bad",
};

export function Chip({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-bold ${TONES[tone]}`}>{children}</span>;
}

/** Where an invoice stands from the client's side: paid, being checked, sent back, or waiting for payment. */
export function invoiceTone(invoice: Pick<Invoice, "status" | "submissions" | "paidCents">): { tone: Tone; label: string } {
  if (invoice.status === "Paid") return { tone: "paid", label: "Paid" };
  const latest = invoice.submissions[0]?.status;
  if (latest === "Pending") return { tone: "review", label: "In review" };
  if (latest === "Rejected") return { tone: "rejected", label: "Not confirmed" };
  if (invoice.paidCents > 0) return { tone: "unpaid", label: "Partly paid" };
  return { tone: "unpaid", label: "Unpaid" };
}

export const invoiceNumber = (invoice: Pick<Invoice, "year" | "month">) => `INV-${invoice.year}-${String(invoice.month).padStart(2, "0")}`;

export function DownloadIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path d="M12 3v12m0 0l4-4m-4 4l-4-4M3 17v2a2 2 0 002 2h14a2 2 0 002-2v-2" />
    </svg>
  );
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * While mounted: keeps Tab inside `ref`, closes on Escape, stops the page behind from scrolling, and puts focus
 * back where it was when it unmounts (WCAG 2.4.3).
 * shortcut: copied from apps/admin/src/app/components/ui.tsx; the two apps share no package, keep them in step.
 */
export function useFocusTrap(ref: RefObject<HTMLElement | null>, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const panel = ref.current;
    if (!panel) return;
    const returnTo = document.activeElement as HTMLElement | null;
    if (!panel.contains(document.activeElement)) panel.querySelector<HTMLElement>(FOCUSABLE)?.focus();

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || !panel) return;
      const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
      returnTo?.focus?.();
    };
  }, [ref]);
}

