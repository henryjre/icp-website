import { lazy, Suspense, useId, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { Calendar, ChevronDown, FileText, ImageIcon, Loader2, Pencil, Plus, RefreshCw, Trash2, User, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { formatInstallationLocation } from "@icp/shared";
import type {
  CardinalDirection,
  InspectionRowDTO,
  InstallationRowDTO,
  ProjectDocumentDTO,
  ReceivingRowDTO,
  SaveInspectionRequestDTO,
  SaveInstallationRequestDTO,
  SaveReceivingRequestDTO,
  StageRecordDTO,
  StageType,
  UploadedStageFileDTO,
} from "@icp/shared";
import { apiClient } from "../../lib/api/client";
import { toast } from "../Toast";
import { MAX_PHOTOS, toPhotoValue, uploadFiles } from "./UploadFields";
import type { StagePhotoValue } from "./UploadFields";

// One shape for every stage's batch row. `bad` is failed (inspection) or damaged (receiving) pieces;
// `note` is observed damage (inspection) or remarks.
export interface Row {
  id: string;
  batch: string;
  passed: number;
  bad: number;
  note: string;
  repairDate: string;
  repairPhotos: StagePhotoValue[];
  cb: string;
  direction: CardinalDirection;
  isEndPart: boolean;
}

export interface Draft {
  date: string;
  personName: string;
  rows: Row[];
  photos: StagePhotoValue[];
  pdf: UploadedStageFileDTO | null;
}

export const STAGE_META: Record<StageType, { name: string; dateLabel: string; person?: string; photos?: string; doc?: string; noun: string }> = {
  PRE_DELIVERY_INSPECTION: { name: "Pre-Delivery Inspection", dateLabel: "Inspection Date", person: "Inspected by", photos: "Post-fabrication photos", doc: "RIN / Inspection Sheet", noun: "assessment" },
  DELIVERY_RECEIVING: { name: "Delivery Receiving", dateLabel: "Delivery Date", person: "Received by", photos: "Delivery photos", doc: "Delivery Receipt", noun: "assessment" },
  INSTALLATION: { name: "Installation", dateLabel: "Installation Date", noun: "location" },
};

const DIRECTIONS: Record<CardinalDirection, string> = { N: "North", E: "East", S: "South", W: "West" };

let rowSeq = 0;
const newRowId = () => `new-${++rowSeq}`;

export const fmtDate = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });

export function fromRecord(record: StageRecordDTO): Draft {
  return {
    date: record.date.slice(0, 10),
    personName: record.personName ?? "",
    photos: record.photos.map(toPhotoValue),
    pdf: record.pdf,
    rows: record.rows.map((r) => {
      const x = r as Partial<InspectionRowDTO & ReceivingRowDTO & InstallationRowDTO>;
      return {
        id: r.id,
        batch: r.batch,
        passed: x.passedQty ?? 0,
        bad: x.failedQty ?? x.damagedQty ?? 0,
        note: x.observedDamage ?? x.remarks ?? "",
        repairDate: x.repairDate?.slice(0, 10) ?? "",
        repairPhotos: x.repairPhotos?.map(toPhotoValue) ?? [],
        cb: x.catchBasinNumber ?? "",
        direction: x.direction ?? "N",
        isEndPart: x.isEndPart ?? false,
      };
    }),
  };
}

// The whole record, with existing file keys, so a save never drops files.
export function toBody(stage: StageType, d: Draft): SaveInspectionRequestDTO | SaveReceivingRequestDTO | SaveInstallationRequestDTO {
  const opt = (s: string) => s.trim() || undefined;
  if (stage === "INSTALLATION") {
    return { date: d.date, rows: d.rows.map((r) => ({ batch: r.batch, catchBasinNumber: r.cb, direction: r.direction, isEndPart: r.isEndPart, remarks: opt(r.note) })) };
  }
  const base = { date: d.date, personName: d.personName.trim(), photos: d.photos, pdf: d.pdf };
  if (stage === "DELIVERY_RECEIVING") {
    return { ...base, rows: d.rows.map((r) => ({ batch: r.batch, passedQty: r.passed, damagedQty: r.bad, remarks: opt(r.note) })) };
  }
  return {
    ...base,
    rows: d.rows.map((r) => ({
      batch: r.batch,
      passedQty: r.passed,
      failedQty: r.bad,
      ...(r.bad ? { observedDamage: r.note.trim(), repairDate: r.repairDate || undefined, repairPhotos: r.repairPhotos } : { repairPhotos: [] }),
    })),
  };
}

const EASE = [0.22, 1, 0.36, 1] as const;
// Stage content padding inside the stepper card.
export const PANEL = "px-4 pb-5 pt-4 sm:px-6 sm:pb-[22px] sm:pt-5";
const LABEL = "text-[11px] font-medium uppercase tracking-[0.06em] text-brand-muted";
const EMPTY = "font-medium text-[#9aa8c0]";
// In-card inputs: white with a visible border so they read as editable on the white card.
const INPUT =
  "h-[38px] w-full min-w-0 rounded-[10px] border border-[#b4c3da] bg-[#fff] px-3 text-sm font-semibold text-brand-primary tabular-nums shadow-[inset_0_1px_2px_rgba(16,24,64,.05)] transition hover:border-[#8fa5c7] focus:border-brand-primary focus:outline-none focus:ring-[3px] focus:ring-brand-primary/20 placeholder:font-normal placeholder:text-[#7d8ba3]";
const ICON_BTN =
  "grid h-8 w-8 place-items-center rounded-lg text-[#8a97ae] transition-colors hover:bg-[#f5f7fc] hover:text-brand-primary cursor-pointer disabled:cursor-not-allowed disabled:opacity-50";
export const BTN =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-brand-border bg-white px-4 text-sm font-medium text-brand-primary transition-colors hover:bg-[#f5f7fc] cursor-pointer disabled:cursor-not-allowed disabled:opacity-45";
export const BTN_PRIMARY =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-brand-primary px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-primary-hover cursor-pointer disabled:cursor-not-allowed disabled:opacity-45";
// The page's upload dropzone: 2px dashed brand border, light fill, sky border on hover.
const DASHED = "border-2 border-dashed border-brand-border bg-[#f5f7fc] transition-colors hover:border-brand-secondary/60 cursor-pointer";
const NOTE = "col-span-full m-0 border-t border-brand-border/40 pt-2.5 text-[13px] text-brand-muted";
// On phones the batch spans the row so the counts (passed vs failed/damaged) sit side by side.
const WIDE = "col-span-2 sm:col-span-1";
const CARD = "grid grid-cols-2 content-start gap-x-4 gap-y-2.5 rounded-xl border bg-white px-4 py-3 sm:grid-cols-4";

function Kv({ label, value, tone = "", className = "" }: { label: string; value: ReactNode; tone?: string; className?: string }) {
  return (
    <div className={`grid min-w-0 content-start gap-0.5 ${className}`}>
      <small className={LABEL}>{label}</small>
      <span className={`break-words text-sm font-semibold tabular-nums ${tone}`}>{value}</span>
    </div>
  );
}

// Lazy so the viewer stays out of the element page's main chunk, as in PrecastElementDetail.
const DocumentViewer = lazy(() => import("../DocumentViewer").then((mod) => ({ default: mod.DocumentViewer })));

type Viewing = { id: string; name: string; mimeType: string; getUrl: () => Promise<string> };

// Opens a stage file in the shared full-screen DocumentViewer.
function FileViewer({ file, onClose }: { file: Viewing | null; onClose: () => void }) {
  const doc: ProjectDocumentDTO | null = file && {
    id: file.id, name: file.name, mimeType: file.mimeType, category: "TEST_RESULT", scope: "ELEMENT",
    type: file.mimeType === "application/pdf" ? "PDF" : "OTHER", size: "", uploadedBy: "", date: "", isConfidential: false,
  };
  return (
    <AnimatePresence>
      {file && doc && (
        <Suspense fallback={null}>
          <DocumentViewer doc={doc} projectId="" getDownloadUrl={file.getUrl} onClose={onClose} />
        </Suspense>
      )}
    </AnimatePresence>
  );
}

function Thumb({ photo, size, onRemove }: { photo: StagePhotoValue; size: string; onRemove?: () => void }) {
  const [open, setOpen] = useState(false);
  const url = photo.url;
  const img = url ? (
    <>
      <button type="button" onClick={() => setOpen(true)} title={photo.name} aria-label={`View ${photo.name}`} className="block rounded-lg cursor-zoom-in">
        <img src={url} alt={photo.name} className={`${size} rounded-lg border border-brand-border/60 object-cover`} />
      </button>
      <FileViewer
        file={open ? { id: photo.s3Key, name: photo.name, mimeType: photo.mimeType, getUrl: () => Promise.resolve(url) } : null}
        onClose={() => setOpen(false)}
      />
    </>
  ) : (
    <span title={photo.name} className={`grid ${size} place-items-center rounded-lg border border-brand-border/60 bg-[#f5f7fc] text-[#9aa8c0]`}>
      <ImageIcon className="h-[18px] w-[18px]" aria-hidden />
      <span className="sr-only">{photo.name}</span>
    </span>
  );
  if (!onRemove) return img;
  return (
    <span className="relative">
      {img}
      <button type="button" aria-label={`Remove ${photo.name}`} onClick={onRemove} className="absolute -right-1.5 -top-1.5 rounded-full border border-brand-border bg-white p-0.5 text-brand-muted hover:text-brand-primary cursor-pointer">
        <X className="h-3 w-3" />
      </button>
    </span>
  );
}

function AddTile({ label, size, busy, onFiles }: { label: string; size: string; busy: boolean; onFiles: (files: File[]) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={ref}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) onFiles(files);
        }}
      />
      <button type="button" aria-label={label} title={label} disabled={busy} onClick={() => ref.current?.click()} className={`grid ${size} place-items-center rounded-lg text-brand-secondary disabled:cursor-wait ${DASHED}`}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
      </button>
    </>
  );
}

function BatchCard({ stage, row, actions }: { stage: StageType; row: Row; actions: ReactNode }) {
  const pad = actions ? "pr-[72px] sm:pr-[120px]" : "";
  let cells: ReactNode;
  let note: ReactNode;
  let extra: ReactNode = null;
  if (stage === "INSTALLATION") {
    cells = (
      <>
        <Kv label="Catch Basin Number" value={formatInstallationLocation(row.cb, row.isEndPart)} />
        <Kv label="Batch" value={row.batch} />
        <Kv label="Cardinal Direction" value={DIRECTIONS[row.direction]} />
        <Kv label="End part" value={row.isEndPart ? "Yes" : "No"} />
      </>
    );
    note = row.note ? <><b className="font-semibold text-brand-primary">Remarks:</b> {row.note}</> : "No remarks";
  } else if (stage === "PRE_DELIVERY_INSPECTION") {
    cells = (
      <>
        <Kv label="Batch" value={row.batch} className={WIDE} />
        <Kv label="Passed" value={`${row.passed} pcs`} tone="text-green-700" />
        <Kv label="Failed" value={row.bad ? `${row.bad} pcs` : "0"} tone={row.bad ? "text-red-700" : EMPTY} />
        {!row.bad ? <Kv label="Repair date" value="—" tone={EMPTY} className={WIDE} /> : row.repairDate ? <Kv label="Repair date" value={fmtDate(row.repairDate)} className={WIDE} /> : <Kv label="Repair date" value="Not repaired" tone="text-red-700" className={WIDE} />}
      </>
    );
    note = row.bad ? <><b className="font-semibold text-brand-primary">Observed Damage:</b> {row.note || "Not described"}</> : "No issues noted";
    if (row.bad) {
      extra = (
        <div className={`col-span-full grid gap-1.5 ${pad}`}>
          <small className={LABEL}>Post-repair photos</small>
          <div className="flex flex-wrap items-center gap-2">
            {row.repairPhotos.map((p) => <Thumb key={p.s3Key} photo={p} size="h-11 w-11" />)}
            {!row.repairPhotos.length && <span className="text-[13px] text-brand-muted">No photos yet</span>}
          </div>
        </div>
      );
    }
  } else {
    cells = (
      <>
        <Kv label="Batch" value={row.batch} className={WIDE} />
        <Kv label="Passed" value={`${row.passed} pcs`} tone="text-green-700" />
        <Kv label="With damage" value={row.bad ? `${row.bad} pcs` : "0"} tone={row.bad ? "text-[#b45309]" : EMPTY} />
        <div className="hidden sm:block" />
      </>
    );
    note = row.note ? <><b className="font-semibold text-brand-primary">Remarks:</b> {row.note}</> : row.bad ? "No remarks" : "No issues noted";
  }
  return (
    <div className={`relative ${CARD} border-brand-border/60`}>
      {cells}
      <p className={`${NOTE} ${pad}`}>{note}</p>
      {extra}
      {actions}
    </div>
  );
}

interface EntryProps {
  stage: StageType;
  elementId: string;
  initial: Row | null;
  defaultBatch: string;
  submitLabel: string;
  fromHeight: number;
  saving: boolean;
  onCancel: () => void;
  onSubmit: (row: Row) => void;
}

// Add / edit state of a batch: the same card as the view, with inputs where the values sit.
function EntryCard({ stage, elementId, initial, defaultBatch, submitLabel, fromHeight, saving, onCancel, onSubmit }: EntryProps) {
  const reduce = useReducedMotion();
  const uid = useId();
  const [r, setR] = useState(() => ({
    ...(initial ?? { id: newRowId(), batch: defaultBatch, note: "", repairDate: "", repairPhotos: [], cb: "", direction: "N" as CardinalDirection, isEndPart: false }),
    passed: initial ? String(initial.passed) : "",
    bad: initial ? String(initial.bad) : "0",
  }));
  const [uploading, setUploading] = useState(false);
  const set = (patch: Partial<typeof r>) => setR((x) => ({ ...x, ...patch }));
  const bad = Number(r.bad) || 0;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const num = (s: string) => (s.trim() === "" ? 0 : Number(s));
    const passed = num(r.passed);
    const badQty = stage === "INSTALLATION" ? 0 : num(r.bad);
    if (!r.batch.trim()) return void toast.error("Enter the batch.");
    if (stage === "INSTALLATION") {
      if (!r.cb.trim()) return void toast.error("Enter the catch basin number.");
    } else {
      if (![passed, badQty].every((n) => Number.isInteger(n) && n >= 0)) return void toast.error("Quantities must be whole numbers of 0 or more.");
      if (passed + badQty === 0) return void toast.error("Enter at least one piece.");
      if (stage === "PRE_DELIVERY_INSPECTION" && badQty > 0 && !r.note.trim()) return void toast.error("Describe the observed damage.");
    }
    const failed = stage === "PRE_DELIVERY_INSPECTION" && badQty > 0;
    onSubmit({
      ...r,
      batch: r.batch.trim(),
      passed,
      bad: badQty,
      note: r.note.trim(),
      cb: r.cb.trim(),
      repairDate: failed ? r.repairDate : "",
      repairPhotos: failed ? r.repairPhotos : [],
    });
  };

  const addRepairPhotos = async (files: File[]) => {
    setUploading(true);
    const added = await uploadFiles(elementId, files, "photo", MAX_PHOTOS - r.repairPhotos.length);
    setUploading(false);
    if (added.length) setR((x) => ({ ...x, repairPhotos: [...x.repairPhotos, ...added] }));
  };

  const field = (label: string, input: ReactNode, className = "") => (
    <label className={`grid min-w-0 content-start gap-0.5 ${className}`}>
      <small className={LABEL}>{label}</small>
      {input}
    </label>
  );
  const remarks = (
    <label className={`${NOTE} flex items-center gap-2`}>
      <b className="whitespace-nowrap font-semibold text-brand-primary">Remarks:</b>
      <input value={r.note} maxLength={1000} onChange={(e) => set({ note: e.target.value })} placeholder="Optional" className={`${INPUT} flex-1 font-normal`} />
    </label>
  );
  const qty = (label: string, key: "passed" | "bad") =>
    field(label, <input type="number" min={0} step={1} inputMode="numeric" placeholder="0" value={r[key]} onChange={(e) => set({ [key]: e.target.value })} className={INPUT} />);
  const batchField = (autoFocus: boolean, className = "") =>
    field("Batch", <input value={r.batch} maxLength={30} autoFocus={autoFocus} onChange={(e) => set({ batch: e.target.value })} className={INPUT} />, className);

  let body: ReactNode;
  if (stage === "INSTALLATION") {
    body = (
      <>
        {field("Catch Basin Number", <input value={r.cb} maxLength={30} autoFocus placeholder="CB-12" onChange={(e) => set({ cb: e.target.value })} className={INPUT} />)}
        {batchField(false)}
        {field(
          "Cardinal Direction",
          <span className="relative block">
            <select value={r.direction} onChange={(e) => set({ direction: e.target.value as CardinalDirection })} className={`${INPUT} appearance-none pr-9 cursor-pointer`}>
              {Object.entries(DIRECTIONS).map(([v, name]) => <option key={v} value={v}>{name}</option>)}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-muted" aria-hidden />
          </span>,
        )}
        <div className="grid min-w-0 content-start gap-0.5">
          <small id={`${uid}-end`} className={LABEL}>End part</small>
          <button
            type="button"
            role="switch"
            aria-checked={r.isEndPart}
            aria-labelledby={`${uid}-end`}
            onClick={() => set({ isEndPart: !r.isEndPart })}
            className={`relative mt-[7px] h-6 w-11 rounded-full transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary ${r.isEndPart ? "bg-brand-primary" : "bg-[#c8d5e8]"}`}
          >
            <span className={`absolute left-[3px] top-[3px] h-[18px] w-[18px] rounded-full bg-white shadow-[0_1px_3px_rgba(16,24,64,.25)] transition-transform ${r.isEndPart ? "translate-x-5" : ""}`} />
          </button>
        </div>
        {remarks}
      </>
    );
  } else if (stage === "DELIVERY_RECEIVING") {
    body = (
      <>
        {batchField(true, WIDE)}
        {qty("Passed", "passed")}
        {qty("With damage", "bad")}
        <div className="hidden sm:block" />
        {remarks}
      </>
    );
  } else {
    body = (
      <>
        {batchField(true, WIDE)}
        {qty("Passed", "passed")}
        {qty("Failed", "bad")}
        {bad > 0
          ? field("Repair date", <input type="date" value={r.repairDate} onChange={(e) => set({ repairDate: e.target.value })} className={INPUT} />, WIDE)
          : <Kv label="Repair date" value="—" tone={EMPTY} className={WIDE} />}
        {bad > 0 ? (
          <label className={`${NOTE} flex items-center gap-2`}>
            <b className="whitespace-nowrap font-semibold text-brand-primary">Observed Damage:</b>
            <input value={r.note} maxLength={1000} onChange={(e) => set({ note: e.target.value })} placeholder="Describe the damage" className={`${INPUT} flex-1 font-normal`} />
          </label>
        ) : (
          <p className={NOTE}>No issues noted</p>
        )}
        {bad > 0 && (
          <div className="col-span-full grid gap-1.5">
            <small className={LABEL}>Post-repair photos</small>
            <div className="flex flex-wrap items-center gap-2">
              {r.repairPhotos.map((p) => (
                <Thumb key={p.s3Key} photo={p} size="h-11 w-11" onRemove={() => set({ repairPhotos: r.repairPhotos.filter((x) => x !== p) })} />
              ))}
              {r.repairPhotos.length < MAX_PHOTOS && <AddTile label="Upload post-repair photos" size="h-11 w-11" busy={uploading} onFiles={(f) => void addRepairPhotos(f)} />}
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <motion.form
      onSubmit={submit}
      onKeyDown={(e) => { if (e.key === "Escape") onCancel(); }}
      initial={reduce ? false : { height: fromHeight || 0, opacity: fromHeight ? 1 : 0 }}
      animate={{ height: "auto", opacity: 1 }}
      transition={{ duration: 0.32, ease: EASE }}
      style={{ overflow: "hidden" }}
      aria-label={submitLabel}
      className={`${CARD} border-brand-primary shadow-[0_0_0_3px_rgba(26,35,126,.08)]`}
    >
      {body}
      <div className="col-span-full flex justify-end gap-2">
        <button type="button" onClick={onCancel} className={BTN}>Cancel</button>
        <button type="submit" disabled={saving || uploading} className={BTN_PRIMARY}>
          {saving ? "Saving..." : uploading ? "Uploading..." : submitLabel}
        </button>
      </div>
    </motion.form>
  );
}

interface PanelProps {
  stage: StageType;
  elementId: string;
  defaultBatch: string;
  rec: Draft;
  // The saved record, or undefined for a draft.
  record?: StageRecordDTO;
  canEdit: boolean;
  saving: boolean;
  // Saved records persist immediately; resolves false when the save failed.
  onChange: (next: Draft) => Promise<boolean>;
  onCommit: () => void;
  onDiscard: () => void;
}

export function StagePanel({ stage, elementId, defaultBatch, rec, record, canEdit, saving, onChange, onCommit, onDiscard }: PanelProps) {
  const reduce = useReducedMotion();
  const m = STAGE_META[stage];
  const isNew = !record;
  const [entry, setEntry] = useState<{ id: string | null; from: number } | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const pdfInput = useRef<HTMLInputElement>(null);
  const addLabel = stage === "INSTALLATION" ? "Add location" : "Add assessment";

  const saveRow = async (row: Row) => {
    const rows = entry?.id ? rec.rows.map((r) => (r.id === entry.id ? row : r)) : [...rec.rows, row];
    if (await onChange({ ...rec, rows })) setEntry(null);
  };
  const remove = (id: string) => {
    const done = onChange({ ...rec, rows: rec.rows.filter((r) => r.id !== id) });
    setRemoving(null);
    setConfirm(null);
    return done;
  };

  const upload = async (files: File[], kind: "photo" | "pdf") => {
    setUploading(true);
    const added = await uploadFiles(elementId, files, kind, kind === "pdf" ? 1 : MAX_PHOTOS - rec.photos.length);
    setUploading(false);
    if (!added.length) return;
    await onChange(kind === "pdf" ? { ...rec, pdf: added[0] } : { ...rec, photos: [...rec.photos, ...added] });
  };

  const [viewing, setViewing] = useState<Viewing | null>(null);

  const actions = (row: Row) => {
    if (!canEdit) return null;
    const asking = confirm === row.id;
    const canRemove = rec.rows.length > 1;
    const slide = (x: number) => (reduce ? false : { opacity: 0, x });
    return (
      <span className="absolute bottom-2 right-2 inline-flex items-center gap-0.5">
        {asking && <motion.span key="ask" initial={slide(64)} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.3, ease: EASE }} className="mr-1 text-[12.5px] font-semibold text-red-700">Remove?</motion.span>}
        {asking && (
          <motion.button key="keep" type="button" initial={slide(34)} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.26, ease: EASE }} onClick={() => setConfirm(null)} aria-label={`Keep this ${m.noun}`} title="Keep" className={ICON_BTN}>
            <X className="h-[15px] w-[15px]" />
          </motion.button>
        )}
        {!asking && (
          <button key="edit" type="button" disabled={saving} onClick={(e) => { setConfirm(null); setEntry({ id: row.id, from: e.currentTarget.closest("[data-batch]")?.clientHeight ?? 0 }); }} aria-label={`Edit ${m.noun}`} title="Edit" className={ICON_BTN}>
            <Pencil className="h-[15px] w-[15px]" />
          </button>
        )}
        {canRemove && (
          <button
            key="trash"
            type="button"
            disabled={saving}
            onClick={() => (asking ? (reduce ? void remove(row.id) : setRemoving(row.id)) : setConfirm(row.id))}
            aria-label={asking ? `Confirm remove ${m.noun}` : `Remove ${m.noun}`}
            title="Remove"
            className={`${ICON_BTN} relative z-[1] ${asking ? "bg-red-100 text-red-700 hover:bg-red-100 hover:text-red-700" : "hover:bg-red-100 hover:text-red-700"}`}
          >
            <Trash2 className="h-[15px] w-[15px]" />
          </button>
        )}
      </span>
    );
  };

  const editing = entry?.id != null;
  const docId = record?.document && rec.pdf && record.pdf?.s3Key === rec.pdf.s3Key ? record.document.id : null;

  return (
    <div className={`${PANEL} grid gap-4`}>
      {isNew && canEdit && (
        <div className="grid gap-x-5 gap-y-3.5 sm:grid-cols-2">
          <label className="grid min-w-0 gap-1.5">
            <small className={`${LABEL} inline-flex items-center gap-1.5`}><Calendar className="h-[13px] w-[13px] text-brand-secondary" aria-hidden />{m.dateLabel}</small>
            <input type="date" value={rec.date} onChange={(e) => void onChange({ ...rec, date: e.target.value })} className={INPUT} />
          </label>
          {m.person && (
            <label className="grid min-w-0 gap-1.5">
              <small className={`${LABEL} inline-flex items-center gap-1.5`}><User className="h-[13px] w-[13px] text-brand-secondary" aria-hidden />{m.person}</small>
              <input value={rec.personName} maxLength={120} onChange={(e) => void onChange({ ...rec, personName: e.target.value })} className={INPUT} />
            </label>
          )}
        </div>
      )}

      <div>
        <p className={`${LABEL} mb-1.5`}>{stage === "INSTALLATION" ? "Installation location" : "Assessment"}</p>
        {rec.rows.length > 0 && (
          <div className={`grid gap-2 ${editing ? "" : "auto-rows-fr"}`}>
            {rec.rows.map((row) =>
              entry?.id === row.id ? (
                <EntryCard key={row.id} stage={stage} elementId={elementId} initial={row} defaultBatch={defaultBatch} submitLabel="Save changes" fromHeight={entry.from} saving={saving} onCancel={() => setEntry(null)} onSubmit={(r) => void saveRow(r)} />
              ) : (
                <motion.div
                  key={row.id}
                  data-batch
                  initial={false}
                  animate={removing === row.id ? { opacity: 0, x: 16, scale: 0.98 } : { opacity: 1, x: 0, scale: 1 }}
                  transition={{ duration: 0.22, ease: "easeIn" }}
                  onAnimationComplete={() => { if (removing === row.id) void remove(row.id); }}
                  className="grid"
                >
                  <BatchCard stage={stage} row={row} actions={actions(row)} />
                </motion.div>
              ),
            )}
          </div>
        )}
        {canEdit && (entry && entry.id == null ? (
          <div className={rec.rows.length ? "mt-2" : ""}>
            <EntryCard stage={stage} elementId={elementId} initial={null} defaultBatch={defaultBatch} submitLabel={addLabel} fromHeight={entry.from} saving={saving} onCancel={() => setEntry(null)} onSubmit={(r) => void saveRow(r)} />
          </div>
        ) : (
          <button
            type="button"
            disabled={saving}
            onClick={(e) => { setConfirm(null); setEntry({ id: null, from: e.currentTarget.offsetHeight }); }}
            className={`${rec.rows.length ? "mt-2" : ""} flex min-h-[60px] w-full items-center justify-center gap-2.5 rounded-2xl text-sm font-semibold text-brand-primary disabled:cursor-not-allowed ${DASHED}`}
          >
            <Plus className="h-4 w-4 text-brand-secondary" aria-hidden />{addLabel}
          </button>
        ))}
      </div>

      {m.photos && m.doc && (
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(220px,1fr))]">
          <div className="min-w-0">
            <p className={`${LABEL} mb-1.5`}>{m.photos}</p>
            <div className="flex flex-wrap items-center gap-2">
              {rec.photos.map((p) => <Thumb key={p.s3Key} photo={p} size="h-14 w-14" />)}
              {canEdit && rec.photos.length < MAX_PHOTOS && (
                <AddTile label={`Upload ${m.photos.toLowerCase()}`} size="h-14 w-14" busy={uploading || saving} onFiles={(f) => void upload(f, "photo")} />
              )}
              {!canEdit && !rec.photos.length && <span className="text-[13px] text-brand-muted">No photos</span>}
            </div>
          </div>
          <div className="min-w-0">
            <p className={`${LABEL} mb-1.5`}>{m.doc}</p>
            {canEdit && (
              <input
                ref={pdfInput}
                type="file"
                accept="application/pdf"
                hidden
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  e.target.value = "";
                  if (files.length) void upload(files, "pdf");
                }}
              />
            )}
            {rec.pdf ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!docId}
                  onClick={() => docId && rec.pdf && setViewing({ id: docId, name: rec.pdf.name, mimeType: "application/pdf", getUrl: () => apiClient.getDocumentDownloadUrl(docId) })}
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-xl border border-brand-border/60 bg-white px-3.5 py-2.5 text-left transition-colors enabled:hover:bg-[#f5f7fc] enabled:cursor-pointer"
                >
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand-secondary"><FileText className="h-4 w-4" aria-hidden /></span>
                  <span className="min-w-0">
                    <b className="block truncate text-sm font-semibold text-brand-primary">{rec.pdf.name}</b>
                    <small className="block text-xs text-brand-muted">{docId ? "PDF, tap to view" : "PDF, saved with the record"}</small>
                  </span>
                </button>
                {canEdit && (
                  <button type="button" disabled={uploading || saving} onClick={() => pdfInput.current?.click()} aria-label={`Change ${m.doc}`} title="Change file" className={`${ICON_BTN} h-9 w-9 shrink-0`}>
                    {uploading ? <Loader2 className="h-[15px] w-[15px] animate-spin" /> : <RefreshCw className="h-[15px] w-[15px]" />}
                  </button>
                )}
              </div>
            ) : canEdit ? (
              <button type="button" disabled={uploading || saving} onClick={() => pdfInput.current?.click()} className={`flex w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left disabled:cursor-wait ${DASHED}`}>
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white text-brand-secondary">
                  {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" aria-hidden />}
                </span>
                <span>
                  <b className="block text-sm font-semibold text-brand-primary">Upload PDF</b>
                  <small className="block text-xs text-brand-muted">Up to 25 MB</small>
                </span>
              </button>
            ) : (
              <span className="text-[13px] text-brand-muted">Not attached</span>
            )}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-brand-border/40 pt-3.5 text-[12.5px] text-brand-muted">
        {isNew ? (
          <>
            <span>{rec.rows.length ? "Not saved yet" : `Add at least one ${m.noun} to save this record`}</span>
            <span className="flex gap-2">
              {(rec.rows.length > 0 || rec.photos.length > 0 || rec.pdf) && <button type="button" disabled={saving} onClick={onDiscard} className={BTN}>Discard</button>}
              <button type="button" disabled={!rec.rows.length || saving || uploading || entry != null} onClick={onCommit} className={BTN_PRIMARY}>
                {saving ? "Saving..." : "Save record"}
              </button>
            </span>
          </>
        ) : (
          <span>Last saved by {record.updatedBy}</span>
        )}
      </div>
      <FileViewer file={viewing} onClose={() => setViewing(null)} />
    </div>
  );
}
