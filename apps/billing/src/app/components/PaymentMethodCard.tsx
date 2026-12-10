// A payment method as the client sees it: who to pay and the details to pay with, with a copy button for the number.
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { PaymentMethod } from "../lib/api";
import { methodTones } from "../lib/methodTones";
import { FOCUS } from "./ui";

// shortcut: names, colours and glyphs copied from the admin app's TYPE_META; the two apps share no package, keep them in step.
// QRPh and E-wallet colours are one step darker here: they're set as text on white, and need 4.5:1.
const METHOD_META: Record<PaymentMethod["type"], { name: string; bg: string; fg: string; path: JSX.Element }> = {
  Bank: {
    name: "Bank transfer",
    bg: "#e8edfc",
    fg: "#1a237e",
    path: (
      <>
        <rect x="3" y="7" width="18" height="12" rx="1" />
        <path d="M3 10h18M7 15h4" />
      </>
    ),
  },
  QRPh: {
    name: "QRPh",
    bg: "#d6f0fb",
    fg: "#1a6f96",
    path: (
      <>
        <rect x="4" y="4" width="16" height="16" rx="2" />
        <path d="M9 9h.01M15 9h.01M9 15h.01M15 15h.01" />
      </>
    ),
  },
  Ewallet: {
    name: "E-wallet",
    bg: "#e8f6e0",
    fg: "#357a1c",
    path: (
      <>
        <rect x="2" y="6" width="20" height="14" rx="2" />
        <circle cx="17" cy="13" r="2" />
      </>
    ),
  },
  Check: {
    name: "Check",
    bg: "#fdf3d0",
    fg: "#8a6100",
    path: (
      <>
        <rect x="2" y="6" width="20" height="12" rx="1.5" />
        <path d="M6 14h5M14 14l1.5 1.5L19 12" />
      </>
    ),
  },
};

// The admin app stores `details` as the account name on the first line and the number (or, for checks, pickup
// details) after it; a check's first line starts with this prefix.
const CHECK_PAYEE_PREFIX = "Checks may be made payable to: ";

function splitDetails(method: PaymentMethod): { name: string; rest: string } {
  const [first = "", ...rest] = method.details.split("\n");
  const name = first.startsWith(CHECK_PAYEE_PREFIX) ? first.slice(CHECK_PAYEE_PREFIX.length) : first;
  return { name: name.trim(), rest: rest.join("\n").trim() };
}

/** Copies `value` and says so for two seconds; account numbers lose their spaces, which banking apps reject. */
function CopyButton({ value, what }: { value: string; what: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<number>();
  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value.replace(/\s+/g, ""));
      setState("copied");
    } catch {
      setState("failed");
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState("idle"), 2000);
  }

  return (
    <button
      type="button"
      onClick={copy}
      aria-label={state === "idle" ? `Copy ${what}` : undefined}
      className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${FOCUS} ${
        state === "copied"
          ? "border-status-ok-line bg-status-ok-bg text-status-ok"
          : state === "failed"
            ? "border-status-bad-line bg-status-bad-bg text-status-bad"
            : "border-brand-border bg-white text-brand-primary hover:border-brand-primary/40"
      }`}
    >
      {state === "copied" ? (
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} aria-hidden="true">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      ) : (
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
          <rect x="9" y="9" width="12" height="12" rx="2" />
          <path d="M5 15V5a2 2 0 012-2h10" />
        </svg>
      )}
      <span aria-live="polite">{state === "copied" ? "Copied" : state === "failed" ? "Select it instead" : "Copy"}</span>
    </button>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold text-brand-text-muted">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}

export function PaymentMethodCard({ method }: { method: PaymentMethod }) {
  const meta = METHOD_META[method.type];
  const tones = method.logoUrl && method.brandColor ? methodTones(method.brandColor) : null;
  const { name, rest } = splitDetails(method);
  const isCheck = method.type === "Check";

  return (
    <article className="flex flex-col gap-5 rounded-2xl border border-brand-border bg-white p-6" aria-label={method.label}>
      <header className="flex items-center gap-3">
        {method.logoUrl ? (
          <img
            src={method.logoUrl}
            alt=""
            className="h-10 w-10 shrink-0 rounded-[10px] border object-contain p-1"
            style={{ backgroundColor: tones?.bg ?? "#fff", borderColor: tones?.border ?? "var(--brand-border)" }}
          />
        ) : (
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px]" style={{ backgroundColor: meta.bg }} aria-hidden="true">
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke={meta.fg} strokeWidth={2}>
              {meta.path}
            </svg>
          </span>
        )}
        <div className="min-w-0">
          <h3 className="truncate text-[15px] font-bold text-brand-primary">{method.label}</h3>
          <div className="text-xs font-semibold" style={{ color: meta.fg }}>
            {meta.name}
          </div>
        </div>
      </header>

      {method.imageUrl ? (
        <div className="flex flex-col items-center gap-2">
          <img src={method.imageUrl} alt={`${method.label} QR code`} className="h-44 w-44 rounded-xl border border-brand-border object-contain p-2" />
          <a
            href={method.imageUrl}
            target="_blank"
            rel="noreferrer"
            className={`inline-flex min-h-6 items-center rounded text-xs font-semibold text-brand-primary underline decoration-brand-primary/30 underline-offset-2 hover:decoration-brand-primary ${FOCUS}`}
          >
            Open the QR code full size
          </a>
        </div>
      ) : null}

      {name || rest ? (
        <dl className="flex flex-col gap-3.5">
          {name ? (
            <Field label={isCheck ? "Make checks payable to" : "Account name"}>
              <span className="text-sm font-semibold text-brand-primary">{name}</span>
            </Field>
          ) : null}
          {rest ? (
            isCheck ? (
              <Field label="Pickup or delivery">
                <span className="whitespace-pre-line text-[13px] leading-relaxed text-brand-primary">{rest}</span>
              </Field>
            ) : (
              <Field label="Account number">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                  <span className="tabular-nums-money whitespace-pre-line text-lg font-bold tracking-wide text-brand-primary">{rest}</span>
                  <CopyButton value={rest} what={`${method.label} account number`} />
                </div>
              </Field>
            )
          ) : null}
        </dl>
      ) : null}
    </article>
  );
}
