import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, animate, motion, useReducedMotion, type Easing } from "motion/react";
import { AlertTriangle, Check, ChevronRight, Download, FileText, Image as ImageIcon, Loader2, RotateCw, X } from "lucide-react";
import type { ElementStagesDTO, InspectionRowDTO, StagePhotoDTO, StageRecordDTO, StageType, SummaryColumnKind, SummarySheetDTO } from "@icp/shared";
import { apiClient } from "../../lib/api/client";
import { toast } from "../Toast";
import { BTN, BTN_PRIMARY, FileViewer, fmtDate, type Viewing } from "./StagePanel";
import { errorMessage } from "./UploadFields";
import { ENTER_EASE, EXIT_EASE, useMedia, useSheetDialog } from "./sheet";
import { Badge } from "./StagesSection";

type Section = SummarySheetDTO["sections"][number];
// The summary's sections come in this order; the matching stage record carries the photo and PDF links the sheet itself doesn't.
const STAGES: StageType[] = ["PRE_DELIVERY_INSPECTION", "DELIVERY_RECEIVING", "INSTALLATION"];
const photoView = (p: StagePhotoDTO): Viewing => ({ id: p.s3Key, name: p.name, mimeType: p.mimeType, getUrl: () => Promise.resolve(p.url) });

function Thumbs({ photos, label, onView }: { photos: StagePhotoDTO[]; label: string; onView: (v: Viewing) => void }) {
  return (
    <ul aria-label={label} className="m-0 flex list-none flex-wrap gap-1.5 p-0">
      {photos.map((p) => (
        <li key={p.id}>
          <button
            type="button"
            onClick={() => onView(photoView(p))}
            aria-label={`View ${p.name}`}
            title={p.name}
            className="block cursor-zoom-in rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
          >
            <img src={p.url} alt="" loading="lazy" className="h-12 w-12 rounded-lg border border-brand-border/60 object-cover transition-opacity hover:opacity-85" />
          </button>
        </li>
      ))}
    </ul>
  );
}

const LABEL = "text-[11px] font-semibold uppercase tracking-[0.06em] text-brand-muted";
// The sheet carries ISO dates for Excel; show them like the rest of the page.
const show = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? fmtDate(v) : v);
const num = (v: string) => Number(v) || 0;
const COUNT_TONE: Partial<Record<SummaryColumnKind, string>> = { passed: "text-green-700", failed: "text-red-700", damaged: "text-amber-700" };
const isCount = (k: SummaryColumnKind) => k in COUNT_TONE;
// What each stage did to the pieces, for the counts strip and the stage sentence. Keyed by the server's section titles.
const VERB: Record<string, string> = { "Pre-Delivery Inspection": "Inspected", "Delivery Receiving": "Received", Installation: "Installed" };
const verb = (s: Section) => VERB[s.title] ?? s.title;
// How a short column reads inside a batch row; anything unlisted shows its value as is.
const FMT: Record<string, (v: string) => string> = {
  Batch: (v) => `Batch ${v}`,
  "Repair Date": (v) => `Repaired ${show(v)}`,
  "Repair Photos": (v) => `${v} repair photo${v === "1" ? "" : "s"}`,
  "Cardinal Direction": (v) => `direction: ${v}`,
};
const fmt = (col: string, v: string) => (FMT[col] ?? show)(v);

// Pieces that went through a stage: the count columns summed, or one per row where a stage has none (installation).
function pieces(s: Section) {
  if (s.emptyText) return null;
  const cols = s.columnKinds.flatMap((k, j) => (isCount(k) ? [j] : []));
  return cols.length ? s.rows.reduce((n, r) => n + cols.reduce((m, j) => m + num(r[j]), 0), 0) : s.rows.length;
}

function totals(s: Section) {
  return s.columnKinds.flatMap((k, j) => (isCount(k) ? [{ kind: k, col: s.columns[j], n: s.rows.reduce((a, r) => a + num(r[j]), 0) }] : []));
}

function Counts({ items }: { items: { kind: SummaryColumnKind; col: string; n: string | number }[] }) {
  // Passed always shows; failed and damaged only when there are any.
  const shown = items.filter((t, i) => i === 0 || t.kind === "passed" || num(String(t.n)) > 0);
  return (
    <span className="tabular-nums">
      {shown.map((t, i) => (
        <span key={t.col}>
          {i > 0 && ", "}
          <b className={`font-semibold ${COUNT_TONE[t.kind]}`}>{t.n}</b> {t.col.toLowerCase()}
        </span>
      ))}
    </span>
  );
}

function Overview({ sheet }: { sheet: SummarySheetDTO }) {
  const header = Object.fromEntries(sheet.header);
  const counts = sheet.sections.map(pieces);
  // Flag the last stage that lost pieces against the one before it, e.g. received but not yet installed.
  let gap: string | null = null;
  counts.forEach((n, i) => {
    const prev = counts[i - 1];
    if (i > 0 && n != null && prev != null && n < prev)
      gap = `${prev - n} ${verb(sheet.sections[i - 1]).toLowerCase()} piece${prev - n === 1 ? "" : "s"} not yet ${verb(sheet.sections[i]).toLowerCase()}`;
  });
  const facts = sheet.header.filter(([k]) => !["Project", "Element", "Serial Number", "Status"].includes(k));
  return (
    <div className="grid gap-4 px-5 pb-6 pt-5 min-[900px]:p-6">
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className="m-0 text-[22px] font-extrabold leading-tight tracking-[-0.01em]">{header["Element"] || "Element"}</h3>
          {header["Status"] && <Badge text={header["Status"]} tone={header["Status"] === "Installed" ? "ok" : "info"} className="inline-flex" />}
        </div>
        {header["Project"] && <p className="m-0 text-[13px] text-brand-muted">{header["Project"]}</p>}
        {header["Serial Number"] && <p className="m-0 text-[13px] text-brand-muted">SN {header["Serial Number"]}</p>}
      </div>
      <dl className="m-0 grid grid-cols-3 rounded-2xl border border-brand-border/60 bg-[#fff] px-2 pb-3 pt-3.5 text-center">
        {sheet.sections.map((s, i) => (
          <div key={s.title} className={`grid content-start gap-0.5 ${i ? "border-l border-brand-border" : ""}`}>
            <dt className={`${LABEL} order-last`}>{verb(s)}</dt>
            <dd className="m-0 text-[26px] font-extrabold leading-tight tabular-nums">{counts[i] ?? "—"}</dd>
          </div>
        ))}
      </dl>
      {gap && (
        <p className="m-0 flex items-center gap-2 rounded-xl bg-[#fef3c7] px-3 py-2.5 text-[13px] font-semibold text-[#92400e]">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          {gap}
        </p>
      )}
      <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-3">
        {facts.map(([k, v]) => (
          <div key={k} className="grid min-w-0 content-start gap-0.5">
            <dt className={LABEL}>{k}</dt>
            <dd className={`m-0 break-words text-sm font-semibold ${v ? "" : "font-normal text-brand-muted"}`}>{v ? show(v) : "—"}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function BatchRow({ s, r, photos, onView }: { s: Section; r: string[]; photos?: StagePhotoDTO[]; onView: (v: Viewing) => void }) {
  const counts = s.columnKinds.flatMap((k, j) => (isCount(k) ? [{ kind: k, col: s.columns[j], n: r[j] || "0" }] : []));
  // With the photos themselves shown, their count would only repeat them.
  const short = s.columnKinds.flatMap((k, j) =>
    j > 0 && k === "text" && r[j] && !(photos?.length && s.columns[j] === "Repair Photos") ? [fmt(s.columns[j], r[j])] : []);
  const long = s.columnKinds.flatMap((k, j) => (k === "long" && r[j] ? [r[j]] : []));
  return (
    <li className="grid gap-1 border-t border-brand-border/40 px-3.5 py-3 first:border-t-0">
      <div className="flex flex-wrap justify-between gap-x-3 gap-y-0.5 text-sm">
        <b className="font-semibold">{r[0] ? fmt(s.columns[0], r[0]) : "—"}</b>
        {counts.length ? <Counts items={counts} /> : <span className="text-[13px] text-brand-muted">{short.join(", ")}</span>}
      </div>
      {long.map((t, i) => <p key={i} className="m-0 text-[13px] leading-[1.45]">{t}</p>)}
      {counts.length > 0 && short.length > 0 && <p className="m-0 text-[12.5px] text-brand-muted">{short.join(", ")}</p>}
      {photos && photos.length > 0 && <div className="pt-1"><Thumbs photos={photos} label="Repair photos" onView={onView} /></div>}
    </li>
  );
}

interface StageProps {
  s: Section;
  // Loaded separately from the sheet; until it arrives (or if it fails) files show as text.
  record?: StageRecordDTO;
  onView: (v: Viewing) => void;
  prev: number | null;
  last: boolean;
  nextDone: boolean;
  open: boolean;
  onToggle: () => void;
  at: number;
  reduce: boolean;
}

// One step on the timeline. `at` is when its check pops in; the details and the line to the next step follow it.
function Stage({ s, record, onView, prev, last, nextDone, open, onToggle, at, reduce }: StageProps) {
  const listId = useId();
  const done = !s.emptyText;
  const t = (delay: number, duration: number, ease: Easing = ENTER_EASE) =>
    reduce ? { duration: 0.12 } : { delay: at + delay, duration, ease };
  const [date, ...rest] = s.fields;
  const person = rest.find(([k]) => k.endsWith(" by"))?.[1];
  const photos = rest.find(([k]) => k.toLowerCase().endsWith("photos"))?.[1];
  const doc = rest.find(([, v]) => v === "Attached" || v === "None");
  const sums = totals(s);
  const problem = sums.filter((x) => x.kind !== "passed" && x.n > 0);
  const n = pieces(s) ?? 0;
  const badge = !done ? null
    : problem.length ? { text: problem.map((x) => `${x.n} ${x.kind}`).join(", "), tone: "warn" as const }
    : sums.length ? { text: "All passed", tone: "ok" as const }
    : prev != null ? { text: `${n} of ${prev}`, tone: n >= prev ? "ok" as const : "info" as const }
    : null;
  const rowWord = sums.length ? "batch" : "piece";

  return (
    <div className="flex gap-3.5">
      <div className="flex w-6 shrink-0 flex-col items-center">
        <motion.span
          initial={reduce ? { opacity: 0 } : { scale: 0 }}
          animate={reduce ? { opacity: 1 } : { scale: 1 }}
          transition={t(0, 0.32, [0.34, 1.56, 0.64, 1])}
          className={`grid h-6 w-6 place-items-center rounded-full ${done ? "bg-brand-primary text-white" : "border-2 border-brand-border bg-[#fff]"}`}
        >
          {done && (
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <motion.path d="M20 6 9 17l-5-5" initial={{ pathLength: reduce ? 1 : 0 }} animate={{ pathLength: 1 }} transition={t(0.18, 0.25, "easeOut")} />
            </svg>
          )}
        </motion.span>
        {!last && (
          <motion.span
            initial={reduce ? { opacity: 0 } : { scaleY: 0 }}
            animate={reduce ? { opacity: 1 } : { scaleY: 1 }}
            transition={t(0.22, 0.35, "easeOut")}
            className={`my-1 w-0.5 flex-1 origin-top ${nextDone ? "bg-brand-primary" : "bg-[#c8d5e8]"}`}
          />
        )}
      </div>
      <motion.div
        initial={{ opacity: 0, y: reduce ? 0 : 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={t(0.12, 0.3)}
        className={`grid min-w-0 flex-1 content-start gap-2 ${last ? "" : "pb-6"}`}
      >
        <div className="flex min-h-6 items-center justify-between gap-2">
          <h4 className={`m-0 text-[15px] font-bold ${done ? "" : "text-brand-muted"}`}>{s.title}</h4>
          {badge && <Badge text={badge.text} tone={badge.tone} className="inline-flex" />}
        </div>
        {!done ? (
          <p className="m-0 text-[13px] text-brand-muted">{s.emptyText}</p>
        ) : (
          <>
            {date?.[1] && (
              <p className="m-0 text-[13px] text-brand-muted">
                {verb(s)} {show(date[1])}
                {person && ` by ${person}`}
              </p>
            )}
            {record && (photos != null || doc) ? (
              // Photos and the stage document as two labelled groups, like the Stage Records panel: side by side when there's room.
              <div className="grid gap-x-6 gap-y-3 pt-1 min-[900px]:grid-cols-[minmax(0,1fr)_240px]">
                {photos != null && (
                  <div className="grid content-start gap-1.5">
                    <span className={LABEL}>Photos</span>
                    {record.photos.length
                      ? <Thumbs photos={record.photos} label={`${s.title} photos`} onView={onView} />
                      : <p className="m-0 text-[13px] text-brand-muted">No photos</p>}
                  </div>
                )}
                {doc && (
                  <div className="grid content-start gap-1.5">
                    <span className={LABEL}>{doc[0]}</span>
                    {record.document ? (
                      <button
                        type="button"
                        onClick={() => {
                          const id = record.document!.id;
                          onView({ id, name: record.pdf?.name ?? record.document!.name, mimeType: "application/pdf", getUrl: () => apiClient.getDocumentDownloadUrl(id) });
                        }}
                        className="flex min-h-12 w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-xl border border-brand-border/70 bg-[#fff] px-2.5 py-2 text-left transition-colors hover:bg-background focus-visible:outline-2 focus-visible:outline-brand-primary"
                      >
                        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-card text-brand-muted">
                          <FileText className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <span className="grid min-w-0">
                          <b title={record.pdf?.name ?? record.document.name} className="truncate text-[13px] font-semibold">{record.pdf?.name ?? record.document.name}</b>
                          <span className="text-xs text-brand-muted">PDF</span>
                        </span>
                      </button>
                    ) : (
                      <p className="m-0 text-[13px] text-brand-muted">None attached</p>
                    )}
                  </div>
                )}
              </div>
            ) : (
              (photos != null || doc) && (
                <p className="m-0 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] font-medium">
                  {photos != null && (
                    <span className={`inline-flex items-center gap-1.5 ${num(photos) ? "" : "font-normal text-brand-muted"}`}>
                      <ImageIcon className="h-3.5 w-3.5 text-brand-muted" aria-hidden="true" />
                      {num(photos) ? `${photos} photo${photos === "1" ? "" : "s"}` : "No photos"}
                    </span>
                  )}
                  {doc && (
                    <span className={`inline-flex items-center gap-1.5 ${doc[1] === "Attached" ? "" : "font-normal text-brand-muted"}`}>
                      <FileText className="h-3.5 w-3.5 text-brand-muted" aria-hidden="true" />
                      {doc[1] === "Attached" ? doc[0] : `No ${doc[0]}`}
                    </span>
                  )}
                </p>
              )
            )}
            <p className="m-0 text-sm">
              {sums.length ? <Counts items={sums} /> : <span className="tabular-nums"><b className="font-semibold">{n}</b> piece{n === 1 ? "" : "s"} {verb(s).toLowerCase()}</span>}
            </p>
            {s.rows.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={onToggle}
                  aria-expanded={open}
                  aria-controls={listId}
                  className="-my-1.5 -ml-1 inline-flex min-h-11 cursor-pointer items-center gap-1.5 justify-self-start rounded-lg px-1 text-[13px] font-semibold text-brand-primary hover:bg-background focus-visible:outline-2 focus-visible:outline-brand-primary"
                >
                  <ChevronRight className={`h-3.5 w-3.5 transition-transform duration-200 ${open ? "rotate-90" : ""}`} aria-hidden="true" />
                  {open ? "Hide" : "Show"} {s.rows.length} {rowWord}{s.rows.length === 1 ? "" : rowWord === "batch" ? "es" : "s"}
                </button>
                <AnimatePresence initial={false}>
                  {open && (
                    <motion.ul
                      id={listId}
                      key="rows"
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: reduce ? 0.12 : 0.2, ease: ENTER_EASE }}
                      className="m-0 list-none overflow-hidden rounded-xl border border-brand-border/60 p-0"
                    >
                      {s.rows.map((r, i) => (
                        <BatchRow key={i} s={s} r={r} photos={(record?.rows[i] as InspectionRowDTO | undefined)?.repairPhotos} onView={onView} />
                      ))}
                    </motion.ul>
                  )}
                </AnimatePresence>
              </>
            )}
          </>
        )}
      </motion.div>
    </div>
  );
}

interface Props {
  open: boolean;
  elementId: string;
  fileBase: string;
  onClose: () => void;
}

// What the Excel file holds, read as the element's journey: an overview, then a timeline of its stages.
// Opening: the white stages panel slides off the overview (right on wide screens, down on narrow), then each stage's check pops in.
export function SummaryDialog({ open, elementId, fileBase, onClose }: Props) {
  const reduceMotion = !!useReducedMotion();
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const overviewRef = useRef<HTMLElement>(null);
  const stagesRef = useRef<HTMLElement>(null);
  const [sheet, setSheet] = useState<SummarySheetDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [records, setRecords] = useState<ElementStagesDTO["records"] | null>(null);
  const [viewing, setViewing] = useState<Viewing | null>(null);
  const phone = useMedia("(max-width: 639px)");
  const wide = useMedia("(min-width: 900px)");
  // While a file is open, Escape belongs to the viewer: it listens on the document too, and one press must not close both.
  useSheetDialog(open, panelRef, closeRef, () => { if (!viewing) onClose(); });

  useEffect(() => {
    if (!open) return;
    let live = true;
    setSheet(null);
    setError(null);
    setRecords(null);
    setViewing(null);
    // Photo and PDF links. Optional: without them the sheet still reads, with files as text.
    apiClient.getElementStages(elementId).then((s) => live && setRecords(s.records), () => {});
    apiClient.getStageSummary(elementId).then(
      (s) => {
        if (!live) return;
        // Wide screens have room for every batch list; narrow ones open only the latest recorded stage.
        const done = s.sections.flatMap((x, i) => (x.emptyText || !x.rows.length ? [] : [i]));
        setExpanded(new Set(wide ? done : done.slice(-1)));
        setSheet(s);
      },
      (err) => live && setError(errorMessage(err, "Unable to load summary.")),
    );
    return () => { live = false; };
    // `wide` only seeds which lists start open; a resize mid-view shouldn't refetch.
  }, [open, elementId, reload]);

  // The reveal: start the stages panel over the overview, then move it to its place. Measured, since the overview's size follows its content.
  useLayoutEffect(() => {
    const panel = stagesRef.current, overview = overviewRef.current;
    if (!sheet || reduceMotion || !panel || !overview) return;
    const controls = wide
      ? animate(panel, { x: [-overview.offsetWidth, 0], boxShadow: ["-24px 0 48px rgba(26,35,126,0.14)", "-24px 0 48px rgba(26,35,126,0)"] }, { duration: 0.6, ease: ENTER_EASE, delay: 0.15 })
      : animate(panel, { y: [-overview.offsetHeight, 0] }, { duration: 0.6, ease: ENTER_EASE, delay: 0.15 });
    return () => controls.stop();
    // Run once per loaded sheet, not when the window crosses the breakpoint.
  }, [sheet, reduceMotion]);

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

  const downloadButton = (
    <button type="button" onClick={() => void download()} disabled={busy || (!sheet && !error)} className={`${BTN_PRIMARY} ${phone ? "min-h-12 w-full text-[15px]" : ""}`}>
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
      {busy ? "Preparing file…" : "Download Excel"}
    </button>
  );
  const closeButton = (
    <button ref={closeRef} type="button" onClick={onClose} aria-label="Close summary" className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-xl text-brand-muted transition-colors hover:bg-background hover:text-brand-primary focus-visible:outline-2 focus-visible:outline-brand-primary sm:h-10 sm:w-10">
      <X className="h-[18px] w-[18px]" />
    </button>
  );

  // Checks start once the panel has slid into place.
  const base = reduceMotion ? 0 : 0.75;
  const counts = sheet?.sections.map(pieces) ?? [];
  const stages = sheet && (
    <div className="grid px-5 pb-6 pt-6 min-[900px]:px-8 min-[900px]:pb-8 min-[900px]:pt-7">
      {sheet.sections.map((s, i) => (
        <Stage
          key={s.title}
          s={s}
          record={records?.[STAGES[i]]}
          onView={setViewing}
          prev={i ? counts[i - 1] : null}
          last={i === sheet.sections.length - 1}
          nextDone={!sheet.sections[i + 1]?.emptyText}
          open={expanded.has(i)}
          onToggle={() => setExpanded((e) => { const n = new Set(e); if (!n.delete(i)) n.add(i); return n; })}
          at={base + i * 0.42}
          reduce={reduceMotion}
        />
      ))}
    </div>
  );

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className={`fixed inset-0 z-[999] flex items-center justify-center ${wide ? "p-12" : "sm:p-6"}`}>
          <motion.div key="summary-backdrop" className="absolute inset-0 bg-neutral-950/60 backdrop-blur-sm" {...backdropMotion} onClick={onClose} />
          <motion.div
            key="summary-panel"
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="stage-summary-title"
            {...panelMotion}
            className={`relative flex h-dvh w-full flex-col overflow-hidden bg-[#fff] text-brand-primary shadow-2xl sm:rounded-2xl ${wide ? "sm:h-[min(860px,calc(100dvh-96px))] sm:max-w-[1200px]" : "sm:h-auto sm:max-h-[min(860px,calc(100dvh-48px))] sm:max-w-[920px]"}`}
          >
            <header className="relative z-[2] flex items-center gap-2 border-b border-brand-border/50 bg-[#fff] px-2 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:px-5 sm:py-4 sm:pl-7">
              {phone && closeButton}
              <h2 id="stage-summary-title" className="m-0 flex-1 text-[17px] font-bold sm:text-xl">Summary Sheet</h2>
              {!phone && downloadButton}
              {!phone && closeButton}
            </header>

            {error && (
              <div role="alert" className="m-4 grid justify-items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3.5 sm:m-7">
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
              <div role="status" aria-busy="true" className="grid flex-1 content-start gap-4 bg-brand-card p-5 min-[900px]:p-7">
                <span className="sr-only">Loading summary</span>
                <div className="h-7 w-56 animate-pulse rounded-md bg-[#c8d5e8]/40" />
                <div className="h-20 animate-pulse rounded-2xl bg-[#c8d5e8]/40" />
                <div className="h-24 animate-pulse rounded-2xl bg-[#c8d5e8]/30" />
              </div>
            )}

            {sheet && (wide ? (
              <div className="grid min-h-0 flex-1 grid-cols-[380px_minmax(0,1fr)]">
                <aside ref={overviewRef} aria-label="Element overview" className="overflow-y-auto border-r border-brand-border/50 bg-brand-card">
                  <Overview sheet={sheet} />
                </aside>
                {/* Focusable so keyboard users can scroll it (Safari skips scroll containers otherwise). */}
                <section ref={stagesRef} tabIndex={0} aria-label="Stages" className="relative z-[1] overflow-y-auto bg-[#fff] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-primary">
                  {stages}
                </section>
              </div>
            ) : (
              <div tabIndex={0} aria-label="Summary details" className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-brand-card outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-primary">
                <section ref={overviewRef} aria-label="Element overview">
                  <Overview sheet={sheet} />
                </section>
                <section ref={stagesRef} aria-label="Stages" className="relative z-[1] -mt-3 min-h-full rounded-t-[20px] bg-[#fff] shadow-[0_-1px_0_rgba(200,213,232,0.7),0_-8px_24px_rgba(26,35,126,0.06)]">
                  {stages}
                </section>
              </div>
            ))}

            {phone && (
              <footer className="border-t border-brand-border/50 bg-[#fff] px-4 pb-[max(0.875rem,env(safe-area-inset-bottom))] pt-3">
                {downloadButton}
              </footer>
            )}
          </motion.div>
          <FileViewer file={viewing} onClose={() => setViewing(null)} />
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
