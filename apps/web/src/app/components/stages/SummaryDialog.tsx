import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Download, Loader2, X } from "lucide-react";
import type { SummarySheetDTO } from "@icp/shared";
import { apiClient } from "../../lib/api/client";
import { EASE_STRUCTURAL } from "../../lib/animations";
import { toast } from "../Toast";
import { BTN, BTN_PRIMARY, fmtDate } from "./StagePanel";
import { errorMessage } from "./UploadFields";

const LABEL = "text-[11px] font-medium uppercase tracking-[0.06em] text-brand-muted";
// The sheet carries ISO dates for Excel; show them like the rest of the page.
const show = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? fmtDate(v) : v);
// Count columns read at a glance: passed in green, failed/damaged in red/amber when non-zero.
const cellTone = (col: string, v: string) =>
  col === "Passed" ? "font-semibold text-green-700"
  : col === "Failed" && v && v !== "0" ? "font-semibold text-red-700"
  : col === "With Damage" && v && v !== "0" ? "font-semibold text-[#b45309]"
  : "";

interface Props {
  open: boolean;
  elementId: string;
  fileBase: string;
  onClose: () => void;
}

type Section = SummarySheetDTO["sections"][number];

function Facts({ pairs }: { pairs: [string, string][] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
      {pairs.map(([k, v]) => (
        <div key={k} className="grid min-w-0 content-start gap-0.5">
          <dt className={LABEL}>{k}</dt>
          <dd className={`m-0 break-words text-sm font-semibold ${v ? "text-brand-primary" : "font-normal text-brand-muted"}`}>{v ? show(v) : "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

function Rows({ s }: { s: Section }) {
  return (
    <>
      {/* Wide screens: a real table. */}
      <div className="hidden overflow-hidden rounded-xl border border-brand-border/60 sm:block">
        <table className="w-full border-collapse text-[13.5px] tabular-nums">
          <caption className="sr-only">{s.title}</caption>
          <thead>
            <tr>{s.columns.map((c) => <th key={c} scope="col" className={`whitespace-nowrap bg-[#f5f7fc] px-4 py-2.5 text-left font-semibold ${LABEL}`}>{c}</th>)}</tr>
          </thead>
          <tbody>
            {s.rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (
                  <td key={j} className={`border-t border-brand-border/40 px-4 py-3 align-top text-brand-primary ${c ? cellTone(s.columns[j], c) : "text-brand-muted"}`}>{c ? show(c) : "—"}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* Phones: one card per row, no sideways scrolling. */}
      <ul className="m-0 grid list-none gap-2 p-0 sm:hidden">
        {s.rows.map((r, i) => (
          <li key={i} className="grid grid-cols-2 gap-x-4 gap-y-2.5 rounded-xl border border-brand-border/60 bg-white px-4 py-3">
            {r.map((c, j) => {
              const long = /Remarks|Observed Damage/.test(s.columns[j]);
              return (
                <div key={j} className={`grid min-w-0 content-start gap-0.5 ${long ? "col-span-2" : ""}`}>
                  <span className={LABEL}>{s.columns[j]}</span>
                  <span className={`break-words text-sm text-brand-primary tabular-nums ${long ? "" : "font-semibold"} ${c ? cellTone(s.columns[j], c) : "font-normal text-brand-muted"}`}>{c ? show(c) : "—"}</span>
                </div>
              );
            })}
          </li>
        ))}
      </ul>
    </>
  );
}

// A preview of exactly what the Excel file contains. Same dark glass backdrop and fade as the document viewer;
// the sheet rises in on wide screens and slides up full-screen on phones.
export function SummaryDialog({ open, elementId, fileBase, onClose }: Props) {
  const reduceMotion = useReducedMotion();
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  // The parent passes a new function each render; keep the latest without re-running the open effect.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [sheet, setSheet] = useState<SummarySheetDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [phone, setPhone] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 639px)").matches);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const update = () => setPhone(mq.matches);
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return onCloseRef.current();
      // Keep Tab inside the dialog while it's open.
      if (e.key !== "Tab" || !panelRef.current) return;
      const f = panelRef.current.querySelectorAll<HTMLElement>("button:not(:disabled), a[href], [tabindex]:not([tabindex='-1'])");
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    requestAnimationFrame(() => closeRef.current?.focus());
    let live = true;
    setSheet(null);
    setError(null);
    apiClient.getStageSummary(elementId).then(
      (s) => live && setSheet(s),
      (err) => live && setError(errorMessage(err, "Unable to load summary.")),
    );
    return () => {
      live = false;
      document.body.style.overflow = "";
      document.removeEventListener("keydown", onKey);
      opener?.focus?.();
    };
  }, [open, elementId]);

  const download = async () => {
    setBusy(true);
    try {
      const blob = await apiClient.downloadStageSummary(elementId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${fileBase.replace(/[^A-Za-z0-9._-]/g, "_") || "element"}-summary.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (err) {
      toast.error(errorMessage(err, "Unable to download summary."));
    } finally {
      setBusy(false);
    }
  };

  const header = Object.fromEntries(sheet?.header ?? []);
  const panelMotion = reduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : phone
      ? { initial: { y: "100%" }, animate: { y: 0 }, exit: { y: "100%" } }
      : { initial: { opacity: 0, scale: 0.97, y: 12 }, animate: { opacity: 1, scale: 1, y: 0 }, exit: { opacity: 0, scale: 0.98, y: 8 } };

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[999] flex items-center justify-center sm:p-6">
          <motion.div
            key="summary-backdrop"
            className="absolute inset-0 bg-neutral-950/90 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduceMotion ? 0.05 : 0.18 }}
            onClick={onClose}
          />
          <motion.div
            key="summary-panel"
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="stage-summary-title"
            {...panelMotion}
            transition={{ duration: reduceMotion ? 0.05 : phone ? 0.3 : 0.22, ease: EASE_STRUCTURAL }}
            className="relative flex h-dvh w-full flex-col overflow-hidden bg-white text-brand-primary shadow-2xl sm:h-auto sm:max-h-[min(860px,calc(100dvh-48px))] sm:max-w-[920px] sm:rounded-2xl"
          >
            <header className="flex items-start justify-between gap-3 border-b border-brand-border/40 px-4 pb-4 pt-[max(1.25rem,env(safe-area-inset-top))] sm:px-7 sm:pt-6">
              <div className="min-w-0">
                <h3 id="stage-summary-title" className="text-lg font-bold sm:text-xl">Summary Sheet</h3>
                <p className="mt-0.5 text-[13px] text-brand-muted">
                  {sheet ? [header["Serial Number"], header["Element"]].filter(Boolean).join(", ") : "Loading..."}
                </p>
              </div>
              <button ref={closeRef} type="button" onClick={onClose} aria-label="Close summary" className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-[#8a97ae] transition-colors hover:bg-[#f5f7fc] hover:text-brand-primary cursor-pointer focus-visible:outline-2 focus-visible:outline-brand-primary">
                <X className="h-4 w-4" />
              </button>
            </header>

            <div className="grid flex-1 content-start gap-7 overflow-y-auto px-4 py-5 sm:px-7 sm:py-6">
              {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
              {!sheet && !error && (
                <div aria-busy="true" aria-label="Loading summary" className="grid gap-3">{[0, 1, 2, 3].map((i) => <div key={i} className="h-10 animate-pulse rounded-xl bg-brand-border/30" />)}</div>
              )}
              {sheet && (
                <>
                  <section aria-label="Element" className="rounded-2xl bg-[#f5f7fc] px-4 py-4 sm:px-5">
                    <Facts pairs={sheet.header} />
                  </section>
                  {sheet.sections.map((s, i) => (
                    <section key={s.title} className="grid gap-3.5">
                      <h4 className="m-0 flex items-center gap-2.5 text-[15px] font-bold">
                        <span className={`grid h-6 w-6 place-items-center rounded-full text-xs font-bold ${s.emptyText ? "border border-brand-border bg-[#f5f7fc] text-[#8a97ae]" : "bg-brand-primary text-white"}`}>{i + 1}</span>
                        {s.title}
                      </h4>
                      {s.emptyText ? (
                        <p className="m-0 rounded-xl border border-dashed border-brand-border px-4 py-3 text-[13px] text-brand-muted">{s.emptyText}</p>
                      ) : (
                        <>
                          <Facts pairs={s.fields} />
                          {s.rows.length > 0 && <Rows s={s} />}
                        </>
                      )}
                    </section>
                  ))}
                </>
              )}
            </div>

            <footer className="flex flex-col-reverse gap-2 border-t border-brand-border/40 px-4 pb-[max(0.875rem,env(safe-area-inset-bottom))] pt-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-7">
              <p className="m-0 hidden text-xs text-brand-muted sm:block">The Excel file contains exactly what's shown here.</p>
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <button type="button" onClick={onClose} className={BTN}>Close</button>
                <button type="button" onClick={() => void download()} disabled={busy || !sheet} className={BTN_PRIMARY}>
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                  {busy ? "Preparing file..." : "Download Excel"}
                </button>
              </div>
            </footer>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
