import { useEffect, useRef, useState } from "react";
import { Download, Loader2, X } from "lucide-react";
import type { SummarySheetDTO } from "@icp/shared";
import { apiClient } from "../../lib/api/client";
import { toast } from "../Toast";
import { BTN, BTN_PRIMARY, fmtDate } from "./StagePanel";
import { errorMessage } from "./UploadFields";

const LABEL = "text-[11px] font-medium uppercase tracking-[0.06em] text-brand-muted";
// The sheet carries ISO dates for Excel; show them like the rest of the page.
const show = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? fmtDate(v) : v);

interface Props {
  open: boolean;
  elementId: string;
  fileBase: string;
  onClose: () => void;
}

// A preview of exactly what the Excel file contains. Full-screen on phones.
export function SummaryDialog({ open, elementId, fileBase, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [sheet, setSheet] = useState<SummarySheetDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!open) {
      if (dialog.open) dialog.close();
      return;
    }
    if (!dialog.open) dialog.showModal();
    document.body.style.overflow = "hidden";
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

  return (
    <dialog
      ref={ref}
      aria-labelledby="stage-summary-title"
      onClose={onClose}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      className="m-auto w-[min(880px,calc(100vw-32px))] max-w-none rounded-2xl bg-white p-0 text-brand-primary shadow-[0_24px_64px_rgba(16,24,64,.22)] backdrop:bg-[rgba(13,27,107,.35)] max-sm:m-0 max-sm:h-dvh max-sm:max-h-none max-sm:w-screen max-sm:rounded-none"
    >
      <div className="flex max-h-[calc(100dvh-48px)] flex-col max-sm:h-full max-sm:max-h-none">
        <header className="flex items-start justify-between gap-3 border-b border-brand-border/40 px-4 pb-3.5 pt-5 sm:px-6">
          <div className="min-w-0">
            <h3 id="stage-summary-title" className="text-lg font-bold">Summary Sheet</h3>
            {sheet && <p className="mt-0.5 text-[13px] text-brand-muted">{[header["Serial Number"], header["Element"]].filter(Boolean).join(", ")}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close summary" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[#8a97ae] transition-colors hover:bg-[#f5f7fc] hover:text-brand-primary cursor-pointer">
            <X className="h-[15px] w-[15px]" />
          </button>
        </header>

        <div className="grid flex-1 content-start gap-6 overflow-y-auto px-4 py-5 sm:px-6">
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          {!sheet && !error && (
            <div aria-busy="true" aria-label="Loading summary" className="grid gap-3">{[0, 1, 2, 3].map((i) => <div key={i} className="h-10 animate-pulse rounded-xl bg-brand-border/30" />)}</div>
          )}
          {sheet && (
            <>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
                {sheet.header.map(([k, v]) => (
                  <div key={k} className="grid min-w-0 content-start gap-0.5">
                    <dt className={LABEL}>{k}</dt>
                    <dd className="break-words text-sm font-semibold">{v ? show(v) : <span className="font-normal text-brand-muted">—</span>}</dd>
                  </div>
                ))}
              </dl>
              {sheet.sections.map((s) => (
                <section key={s.title} className="grid gap-2.5">
                  <h4 className="text-sm font-bold">{s.title}</h4>
                  {s.emptyText ? (
                    <p className="rounded-xl border border-dashed border-brand-border px-3.5 py-3 text-[13px] text-brand-muted">{s.emptyText}</p>
                  ) : (
                    <>
                      <div className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-brand-muted">
                        {s.fields.map(([k, v]) => <span key={k}>{k}: <b className="font-semibold text-brand-primary">{v ? show(v) : "—"}</b></span>)}
                      </div>
                      <div className="overflow-x-auto rounded-xl border border-brand-border/60">
                        <table className="w-full border-collapse text-[13.5px] tabular-nums">
                          <caption className="sr-only">{s.title}</caption>
                          <thead>
                            <tr>{s.columns.map((c) => <th key={c} scope="col" className={`whitespace-nowrap bg-[#f5f7fc] px-3.5 py-2.5 text-left font-semibold ${LABEL}`}>{c}</th>)}</tr>
                          </thead>
                          <tbody>
                            {s.rows.map((r, i) => (
                              <tr key={i}>
                                {r.map((c, j) => <td key={j} className={`border-t border-brand-border/40 px-3.5 py-2.5 align-top ${c ? "" : "text-brand-muted"}`}>{c ? show(c) : "—"}</td>)}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </section>
              ))}
            </>
          )}
        </div>

        <footer className="flex justify-end gap-2 border-t border-brand-border/40 px-4 py-3.5 sm:px-6">
          <button type="button" onClick={onClose} className={BTN}>Close</button>
          <button type="button" onClick={() => void download()} disabled={busy} className={BTN_PRIMARY}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {busy ? "Preparing file..." : "Download Excel"}
          </button>
        </footer>
      </div>
    </dialog>
  );
}
