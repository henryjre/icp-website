import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Download, Loader2, RotateCw, X } from "lucide-react";
import type { SummaryColumnKind, SummarySheetDTO } from "@icp/shared";
import { apiClient } from "../../lib/api/client";
import { toast } from "../Toast";
import { BTN, BTN_PRIMARY, fmtDate } from "./StagePanel";
import { errorMessage } from "./UploadFields";
import { ENTER_EASE, EXIT_EASE, usePhone, useSheetDialog } from "./sheet";
import { Badge } from "./StagesSection";

const LABEL = "text-[11px] font-medium uppercase tracking-[0.06em] text-brand-muted";
// The sheet carries ISO dates for Excel; show them like the rest of the page.
const show = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? fmtDate(v) : v);
// Count columns read at a glance: passed in green, failed/damaged in red/amber when non-zero.
const TONE: Partial<Record<SummaryColumnKind, string>> = {
  passed: "font-semibold text-green-700",
  failed: "font-semibold text-red-700",
  damaged: "font-semibold text-amber-700",
};
const cellTone = (kind: SummaryColumnKind, v: string) => (v && v !== "0" && TONE[kind]) || "";

// Identity goes in the title area; the facts grid keeps only what isn't said there.
const TITLE_KEYS = ["Project", "Element", "Serial Number", "Status"];

// Piece totals per section, so nobody adds up batch rows by hand.
function Totals({ s }: { s: Section }) {
  const totals = s.columnKinds.flatMap((kind, j) =>
    kind in TONE ? [[kind, s.columns[j], String(s.rows.reduce((n, r) => n + (Number(r[j]) || 0), 0))] as const] : []);
  if (!totals.length || !s.rows.length) return null;
  return (
    <p className="m-0 ml-auto flex flex-wrap justify-end gap-x-3 text-[13px] font-normal tabular-nums text-brand-muted">
      <span className="sr-only">Totals:</span>
      {totals.map(([kind, col, v]) => (
        <span key={col}><span className={`text-brand-primary ${cellTone(kind, v) || "font-semibold"}`}>{v}</span> {col.toLowerCase()}</span>
      ))}
    </p>
  );
}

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

function Rows({ s, phone }: { s: Section; phone: boolean }) {
  // Render one layout only; long sheets would otherwise double the DOM.
  if (!phone) return (
    <div className="overflow-hidden rounded-xl border border-brand-border/60">
      <table className="w-full border-collapse text-[13.5px] tabular-nums">
        <caption className="sr-only">{s.title}</caption>
        <thead>
          <tr>{s.columns.map((c) => <th key={c} scope="col" className={`whitespace-nowrap bg-background px-4 py-2.5 text-left font-semibold ${LABEL}`}>{c}</th>)}</tr>
        </thead>
        <tbody>
          {s.rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className={`border-t border-brand-border/40 px-4 py-3 align-top text-brand-primary ${c ? cellTone(s.columnKinds[j], c) : "text-brand-muted"}`}>{c ? show(c) : "—"}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  // Phones: one card per row, no sideways scrolling.
  return (
    <ul className="m-0 grid list-none gap-2 p-0">
      {s.rows.map((r, i) => (
        <li key={i} className="grid grid-cols-2 gap-x-4 gap-y-2.5 rounded-xl border border-brand-border/60 bg-white px-4 py-3">
          {r.map((c, j) => {
            const long = s.columnKinds[j] === "long";
            return (
              <div key={j} className={`grid min-w-0 content-start gap-0.5 ${long ? "col-span-2" : ""}`}>
                <span className={LABEL}>{s.columns[j]}</span>
                <span className={`break-words text-sm text-brand-primary tabular-nums ${long ? "" : "font-semibold"} ${c ? cellTone(s.columnKinds[j], c) : "font-normal text-brand-muted"}`}>{c ? show(c) : "—"}</span>
              </div>
            );
          })}
        </li>
      ))}
    </ul>
  );
}

// A summary of what the Excel file contains, plus totals. A lighter backdrop than the document viewer keeps the page in view;
// the sheet rises in on wide screens and slides in from the right, full-screen, on phones.
export function SummaryDialog({ open, elementId, fileBase, onClose }: Props) {
  const reduceMotion = useReducedMotion();
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [sheet, setSheet] = useState<SummarySheetDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const phone = usePhone();
  useSheetDialog(open, panelRef, closeRef, onClose);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setSheet(null);
    setError(null);
    apiClient.getStageSummary(elementId).then(
      (s) => live && setSheet(s),
      (err) => live && setError(errorMessage(err, "Unable to load summary.")),
    );
    return () => { live = false; };
  }, [open, elementId, reload]);

  const download = async () => {
    setBusy(true);
    try {
      const blob = await apiClient.downloadStageSummary(elementId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${fileBase.replace(/[^A-Za-z0-9._-]/g, "_") || "element"}-summary.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000); // Safari can abort if revoked before the download starts
    } catch (err) {
      toast.error(errorMessage(err, "Unable to download summary."));
    } finally {
      setBusy(false);
    }
  };

  const header = Object.fromEntries(sheet?.header ?? []);
  // Enter decelerates and settles; exit is shorter and accelerates away. The backdrop matches each panel's timing.
  const enter = (duration: number) => ({ duration, ease: ENTER_EASE });
  const leave = (duration: number) => ({ duration, ease: EXIT_EASE });
  const panelMotion = reduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1, transition: { duration: 0.12 } }, exit: { opacity: 0, transition: { duration: 0.1 } } }
    : phone
      ? { initial: { x: "100%" }, animate: { x: 0, transition: enter(0.42) }, exit: { x: "100%", transition: leave(0.26) } }
      : {
          initial: { opacity: 0, scale: 0.96, y: 16 },
          animate: { opacity: 1, scale: 1, y: 0, transition: enter(0.32) },
          exit: { opacity: 0, scale: 0.98, y: 8, transition: leave(0.16) },
        };
  const backdropMotion = {
    initial: { opacity: 0 },
    animate: { opacity: 1, transition: { duration: reduceMotion ? 0.12 : phone ? 0.3 : 0.24 } },
    exit: { opacity: 0, transition: { duration: reduceMotion ? 0.1 : phone ? 0.26 : 0.16 } },
  };

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[999] flex items-center justify-center sm:p-6">
          <motion.div
            key="summary-backdrop"
            className="absolute inset-0 bg-neutral-950/60 backdrop-blur-sm"
            {...backdropMotion}
            onClick={onClose}
          />
          <motion.div
            key="summary-panel"
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="stage-summary-title"
            {...panelMotion}
            className="relative flex h-dvh w-full flex-col overflow-hidden bg-white text-brand-primary shadow-2xl sm:h-auto sm:max-h-[min(860px,calc(100dvh-48px))] sm:max-w-[920px] sm:rounded-2xl"
          >
            <header className="flex items-start justify-between gap-3 border-b border-brand-border/40 px-4 pb-4 pt-[max(1.25rem,env(safe-area-inset-top))] sm:px-7 sm:pt-6">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <h3 id="stage-summary-title" className="text-lg font-bold sm:text-xl">Summary Sheet</h3>
                  {header["Status"] && <Badge text={header["Status"]} tone={header["Status"] === "Installed" ? "ok" : "info"} className="inline-flex" />}
                </div>
                <p aria-live="polite" className="mt-0.5 text-[13px] text-brand-muted">
                  {sheet ? [header["Project"], header["Serial Number"], header["Element"]].filter(Boolean).join(" · ") : error ? "Couldn't load summary" : "Loading…"}
                </p>
              </div>
              <button ref={closeRef} type="button" onClick={onClose} aria-label="Close summary" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-brand-muted sm:h-9 sm:w-9 transition-colors hover:bg-background hover:text-brand-primary cursor-pointer focus-visible:outline-2 focus-visible:outline-brand-primary">
                <X className="h-4 w-4" />
              </button>
            </header>

            {/* Focusable so keyboard users can scroll it (Safari skips scroll containers otherwise). */}
            <div tabIndex={0} aria-label="Summary details" className="grid flex-1 content-start gap-7 overflow-y-auto px-4 py-5 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-primary sm:px-7 sm:py-6">
              {error && (
                <div role="alert" className="grid justify-items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3.5">
                  <p className="m-0 text-sm font-medium text-red-800">
                    {error}
                    <span className="mt-0.5 block text-[13px] font-normal text-red-700">Try again, or download the Excel file instead.</span>
                  </p>
                  <button type="button" onClick={() => setReload((n) => n + 1)} className={BTN}>
                    <RotateCw className="h-4 w-4" />
                    Try again
                  </button>
                </div>
              )}
              {!sheet && !error && (
                <div role="status" aria-busy="true" className="grid gap-3">
                  <span className="sr-only">Loading summary</span>
                  {/* Echoes the loaded layout: facts block, then a heading and rows per section. */}
                  <div className="h-24 animate-pulse rounded-2xl bg-brand-border/30" />
                  {[0, 1].map((i) => (
                    <div key={i} className="mt-4 grid gap-3">
                      <div className="h-5 w-48 animate-pulse rounded-md bg-brand-border/30" />
                      <div className="h-24 animate-pulse rounded-xl bg-brand-border/30" />
                    </div>
                  ))}
                </div>
              )}
              {sheet && (
                <>
                  <section aria-label="Element" className="rounded-2xl bg-background px-4 py-4 sm:px-5">
                    <Facts pairs={sheet.header.filter(([k]) => !TITLE_KEYS.includes(k))} />
                  </section>
                  {sheet.sections.map((s, i) => (
                    <section key={s.title} className="grid gap-3.5">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        <h4 className="m-0 flex items-center gap-2.5 text-[15px] font-bold">
                          <span className={`grid h-6 w-6 place-items-center rounded-full text-xs font-bold ${s.emptyText ? "border border-brand-border bg-background text-brand-muted" : "bg-brand-primary text-white"}`}>{i + 1}</span>
                          {s.title}
                        </h4>
                        <Totals s={s} />
                      </div>
                      {s.emptyText ? (
                        <p className="m-0 rounded-xl border border-dashed border-brand-border px-4 py-3 text-[13px] text-brand-muted">{s.emptyText}</p>
                      ) : (
                        <>
                          <Facts pairs={s.fields} />
                          {s.rows.length > 0 && <Rows s={s} phone={phone} />}
                        </>
                      )}
                    </section>
                  ))}
                </>
              )}
            </div>

            <footer className="flex flex-col-reverse gap-2 border-t border-brand-border/40 px-4 pb-[max(0.875rem,env(safe-area-inset-bottom))] pt-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-7">
              <p className="m-0 hidden text-xs text-brand-muted sm:block">The Excel file has every record shown here, without the totals.</p>
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <button type="button" onClick={onClose} className={BTN}>Close</button>
                <button type="button" onClick={() => void download()} disabled={busy || (!sheet && !error)} className={BTN_PRIMARY}>
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                  {busy ? "Preparing file…" : "Download Excel"}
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
