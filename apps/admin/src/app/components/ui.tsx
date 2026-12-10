// Shared building blocks for the admin pages. Pages compose these instead of copying class strings, so a change to
// a field, button, status colour or dialog behaviour lands everywhere at once.
import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

export const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary focus-visible:ring-offset-2";

const FIELD_BASE =
  "block w-full rounded-lg border border-brand-border bg-white px-3 py-2.5 text-sm text-brand-primary placeholder:text-slate-500 transition-colors focus:outline-none focus:ring-2";
/** A text input under its label. */
export const FIELD = `mt-1.5 ${FIELD_BASE} focus:border-brand-primary focus:ring-brand-primary/20`;
/** A text input that sits in a row with no label above it. */
export const FIELD_BARE = `${FIELD_BASE} focus:border-brand-primary focus:ring-brand-primary/20`;
/** The confirmation input of a destructive action. */
export const FIELD_DANGER = `mt-1.5 ${FIELD_BASE} focus:border-red-600 focus:ring-red-600/20`;

export const PRIMARY_BUTTON = `inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-brand-primary px-4 text-sm font-bold text-white transition-colors hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS}`;
export const SECONDARY_BUTTON = `inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-brand-border bg-white px-4 text-sm font-semibold text-brand-primary transition-colors hover:border-brand-primary/40 disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS}`;
export const DANGER_BUTTON = `inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-red-700 px-4 text-sm font-bold text-white transition-colors hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS}`;
/** An inline text link; min-h-6 keeps it a 24px target (WCAG 2.5.8). */
export const LINK = `inline-flex min-h-6 items-center rounded text-xs font-semibold text-brand-primary underline decoration-brand-primary/30 underline-offset-2 hover:decoration-brand-primary ${FOCUS}`;

// ---------------------------------------------------------------------------
// Status chips: one meaning, one colour, on every page.
// ---------------------------------------------------------------------------

export type Tone = "paid" | "unpaid" | "review" | "rejected" | "neutral";

export const TONES: Record<Tone, string> = {
  paid: "bg-emerald-50 text-emerald-800",
  unpaid: "bg-amber-50 text-amber-900",
  review: "bg-sky-50 text-brand-primary",
  rejected: "bg-red-50 text-red-800",
  neutral: "bg-slate-100 text-slate-700",
};

export function Chip({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-bold transition-colors ${TONES[tone]}`}>
      {children}
    </span>
  );
}

/** An invoice's status as a tone and a label: paid, waiting for review, or unpaid. */
export function invoiceTone(invoice: { status: "Paid" | "Unpaid"; submissions?: { status: string }[] }): { tone: Tone; label: string } {
  if (invoice.status === "Paid") return { tone: "paid", label: "Paid" };
  if (invoice.submissions?.[0]?.status === "Pending") return { tone: "review", label: "In review" };
  return { tone: "unpaid", label: "Unpaid" };
}

// ---------------------------------------------------------------------------
// Focus containment for dialogs and the mobile menu.
// ---------------------------------------------------------------------------

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), iframe, [tabindex]:not([tabindex="-1"])';

/**
 * While mounted: keeps Tab inside `ref`, closes on Escape, stops the page behind from scrolling, and puts focus
 * back where it was when it unmounts (WCAG 2.4.3).
 */
export function useFocusTrap(ref: RefObject<HTMLElement | null>, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const panel = ref.current;
    if (!panel) return;
    const returnTo = document.activeElement as HTMLElement | null;
    // An autoFocus child has already taken focus by now; otherwise start on the first control.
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

const DIALOG_WIDTH = { md: "max-w-md", lg: "max-w-lg", xl: "max-w-4xl" } as const;

export function Dialog({
  labelledBy,
  onClose,
  size = "md",
  children,
}: {
  labelledBy: string;
  onClose: () => void;
  size?: keyof typeof DIALOG_WIDTH;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(panelRef, onClose);

  // On <body>: a transformed or animated ancestor would otherwise contain the fixed overlay and stack it under the page.
  return createPortal(
    <div
      className="anim-backdrop fixed inset-0 z-50 flex justify-center overflow-y-auto bg-brand-primary/40 p-3 sm:p-4"
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div
        // Auto margins, not align-items: with align-items a dialog taller than the screen loses its top above the scroll area.
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        className={`anim-dialog mt-auto w-full sm:mb-auto ${DIALOG_WIDTH[size]} rounded-2xl bg-white shadow-[0_24px_60px_-20px_rgba(26,35,126,0.45)]`}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}

/** The page's title and one-line purpose, the same on every page. */
export function PageHeader({ title, children, aside }: { title: string; children?: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
      <div>
        <h1 className="text-xl font-bold text-brand-primary">{title}</h1>
        {children ? <p className="mt-1 max-w-[62ch] text-[13px] leading-relaxed text-brand-text-muted">{children}</p> : null}
      </div>
      {aside}
    </div>
  );
}
