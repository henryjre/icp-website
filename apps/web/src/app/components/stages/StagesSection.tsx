import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { ChevronDown, ClipboardCheck, Lock, Table2, Truck, Wrench } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { ElementStagesDTO, ElementStatus, StageType } from "@icp/shared";
import { apiClient } from "../../lib/api/client";
import { toast } from "../Toast";
import { STAGE_META, StagePanel, fmtDate, fromRecord, toBody } from "./StagePanel";
import type { Draft } from "./StagePanel";
import { SummaryDialog } from "./SummaryDialog";
import { errorMessage, todayISO } from "./UploadFields";

const STAGES: { key: StageType; icon: LucideIcon }[] = [
  { key: "PRE_DELIVERY_INSPECTION", icon: ClipboardCheck },
  { key: "DELIVERY_RECEIVING", icon: Truck },
  { key: "INSTALLATION", icon: Wrench },
];

type Tone = "ok" | "warn" | "bad" | "info";
const TONE: Record<Tone, string> = {
  ok: "bg-green-100 text-green-700",
  warn: "bg-[#fef3c7] text-[#b45309]",
  bad: "bg-red-100 text-red-700",
  info: "bg-brand-highlight text-[#1b7fb0]",
};

// Outcome in pieces, not rows, and whether failed pieces were repaired.
export function stageBadge(stage: StageType, d: Draft): { text: string; tone: Tone } {
  if (stage === "INSTALLATION") return { text: `${d.rows.length} location${d.rows.length === 1 ? "" : "s"}`, tone: "ok" };
  const bad = d.rows.reduce((n, r) => n + r.bad, 0);
  const pcs = `${bad} ${bad === 1 ? "pc" : "pcs"}`;
  if (stage === "DELIVERY_RECEIVING") return bad ? { text: `${pcs} damaged`, tone: "warn" } : { text: "All received", tone: "ok" };
  if (!bad) return { text: "All passed", tone: "ok" };
  return d.rows.every((r) => !r.bad || r.repairDate) ? { text: `${pcs} repaired`, tone: "info" } : { text: `${pcs} need repair`, tone: "bad" };
}

function Badge({ text, tone, className }: { text: string; tone: Tone; className: string }) {
  return <span className={`items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ${TONE[tone]} ${className}`}>{text}</span>;
}

const emptyDraft = (): Draft => ({ date: todayISO(), personName: "", rows: [], photos: [], pdf: null });
const ROW = "grid w-full grid-cols-[36px_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3.5 text-left sm:gap-3.5 sm:px-5 sm:py-4";
const TILE = "grid h-9 w-9 place-items-center rounded-xl";

interface Props {
  elementId: string;
  elementBatch: string;
  fileBase: string;
  canEdit: boolean;
  heading: ReactNode;
  onStatusChange: (status: ElementStatus) => void;
}

export function StagesSection({ elementId, elementBatch, fileBase, canEdit, heading, onStatusChange }: Props) {
  const reduce = useReducedMotion();
  const [data, setData] = useState<ElementStagesDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<StageType>>(new Set());
  // Unsaved drafts for new stages, and optimistic copies of saved records while a save is in flight.
  const [local, setLocal] = useState<Partial<Record<StageType, Draft>>>({});
  const [saving, setSaving] = useState<StageType | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await apiClient.getElementStages(elementId));
      setError(null);
    } catch (err) {
      setError(errorMessage(err, "Unable to load stage records."));
    }
  }, [elementId]);
  useEffect(() => { void load(); }, [load]);

  const setDraft = (stage: StageType, next: Draft | undefined) =>
    setLocal((l) => {
      const copy = { ...l };
      if (next) copy[stage] = next;
      else delete copy[stage];
      return copy;
    });

  const save = async (stage: StageType, next: Draft): Promise<boolean> => {
    const isNew = !data?.records[stage];
    setSaving(stage);
    if (!isNew) setDraft(stage, next);
    try {
      const { status } = await apiClient.saveStage(elementId, stage, toBody(stage, next));
      onStatusChange(status);
      await load();
      setDraft(stage, undefined);
      toast.success(isNew ? "Record saved" : "Changes saved");
      return true;
    } catch (err) {
      if (!isNew) setDraft(stage, undefined);
      toast.error(errorMessage(err, "Unable to save. Try again."));
      return false;
    } finally {
      setSaving(null);
    }
  };

  const commit = (stage: StageType, d: Draft) => {
    const m = STAGE_META[stage];
    if (!d.date) return void toast.error(`Enter the ${m.dateLabel.toLowerCase()}.`);
    if (m.person && !d.personName.trim()) return void toast.error(`${m.person} is required.`);
    void save(stage, d);
  };

  const toggle = (stage: StageType) =>
    setOpen((s) => {
      const copy = new Set(s);
      if (!copy.delete(stage)) copy.add(stage);
      return copy;
    });

  let progress = "";
  if (data) {
    const recorded = STAGES.filter((s) => data.records[s.key]).length;
    const next = STAGES.find((s) => !data.records[s.key]);
    progress = next ? `${recorded} of 3 stages recorded. Next: ${STAGE_META[next.key].name}.` : "All three stages have been recorded.";
  }

  let body: ReactNode;
  if (error) body = <p role="alert" className="p-5 text-sm text-red-600">{error}</p>;
  else if (!data) body = <div aria-busy="true" aria-label="Loading stage records" className="grid gap-3 p-5">{[0, 1, 2].map((i) => <div key={i} className="h-11 animate-pulse rounded-xl bg-brand-border/30" />)}</div>;
  else {
    body = STAGES.map(({ key, icon: Icon }, i) => {
      const m = STAGE_META[key];
      const record = data.records[key];
      const canDraft = !record && canEdit && data.allowed[key].canSave;
      if (!record && !canDraft) {
        const locked = !data.allowed[key].canSave;
        return (
          <div key={key} className={ROW}>
            <span className={`${TILE} ${locked ? "bg-[#f5f7fc] text-[#9aa8c0]" : "border-[1.5px] border-dashed border-brand-border bg-white text-brand-muted"}`}>
              {locked ? <Lock className="h-4 w-4" aria-hidden /> : <Icon className="h-4 w-4" aria-hidden />}
            </span>
            <span className="min-w-0">
              <span className={`block text-sm font-semibold ${locked ? "text-[#8a97ae]" : "text-brand-primary"}`}>{m.name}</span>
              <span className={`block text-[12.5px] ${locked ? "text-[#8a97ae]" : "text-brand-muted"}`}>
                {locked ? `Available after ${STAGE_META[STAGES[i - 1].key].name}` : "Not yet recorded"}
              </span>
            </span>
          </div>
        );
      }

      const rec = local[key] ?? (record ? fromRecord(record) : emptyDraft());
      const isOpen = open.has(key);
      const n = rec.rows.length;
      const badge = record ? stageBadge(key, rec) : n ? { text: "Draft", tone: "info" as const } : null;
      const meta = record
        ? `${fmtDate(rec.date)}${rec.personName ? ` by ${rec.personName}` : ""}`
        : n ? `Draft with ${n} ${m.noun}${n > 1 ? "s" : ""}, not saved yet` : "Not yet recorded";
      return (
        <div key={key}>
          <button type="button" onClick={() => toggle(key)} aria-expanded={isOpen} aria-controls={`stage-panel-${key}`} className={`group ${ROW} cursor-pointer transition-colors hover:bg-[#f5f7fc] focus-visible:outline-2 focus-visible:-outline-offset-[3px] focus-visible:outline-brand-primary`}>
            <span className={`${TILE} ${record ? "bg-brand-soft text-brand-secondary" : "border-[1.5px] border-dashed border-brand-border bg-white text-brand-muted transition-colors group-hover:border-brand-secondary group-hover:text-brand-secondary"}`}>
              <Icon className="h-4 w-4" aria-hidden />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-brand-primary">{m.name}</span>
              <span className="block text-[12.5px] text-brand-muted">{meta}</span>
              {badge && <Badge {...badge} className="mt-1 inline-flex sm:hidden" />}
            </span>
            <span className="flex items-center gap-3">
              {badge && <Badge {...badge} className="hidden sm:inline-flex" />}
              <ChevronDown className={`h-[18px] w-[18px] text-[#8a97ae] transition-transform duration-300 motion-reduce:transition-none ${isOpen ? "rotate-180" : ""}`} aria-hidden />
            </span>
          </button>
          <AnimatePresence initial={false}>
            {isOpen && (
              <motion.div
                id={`stage-panel-${key}`}
                key="panel"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={reduce ? { duration: 0 } : { duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
                className="overflow-hidden"
              >
                <StagePanel
                  stage={key}
                  elementId={elementId}
                  defaultBatch={elementBatch}
                  rec={rec}
                  record={record}
                  canEdit={canEdit}
                  saving={saving === key}
                  onChange={async (next) => (record ? save(key, next) : (setDraft(key, next), true))}
                  onCommit={() => commit(key, rec)}
                  onDiscard={() => setDraft(key, undefined)}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      );
    });
  }

  return (
    <>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          {heading}
          <p className="mt-1 text-sm text-brand-muted">{progress || "Pre-delivery inspection, delivery receiving and installation."}</p>
        </div>
        <button
          type="button"
          onClick={() => setSummaryOpen(true)}
          aria-haspopup="dialog"
          aria-label="View summary"
          title="View summary"
          className="inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-brand-border bg-white text-sm font-medium text-brand-primary transition-colors hover:bg-[#f5f7fc] cursor-pointer sm:px-4"
        >
          <Table2 className="h-4 w-4" aria-hidden />
          <span className="hidden sm:inline">View summary</span>
        </button>
      </div>
      <div className="divide-y divide-brand-border/40 overflow-hidden rounded-2xl border border-brand-border/60 bg-white shadow-sm">{body}</div>
      <SummaryDialog open={summaryOpen} elementId={elementId} fileBase={fileBase} onClose={() => setSummaryOpen(false)} />
    </>
  );
}
