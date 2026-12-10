import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Check, ClipboardCheck, Clock3, HardHat, Lock, QrCode, Table2, Truck } from "lucide-react";
import type { ElementStagesDTO, ElementStatus, StageType } from "@icp/shared";
import { apiClient } from "../../lib/api/client";
import { toast } from "../Toast";
import { PANEL, STAGE_META, StagePanel, fmtDate, fromRecord, toBody } from "./StagePanel";
import type { Draft } from "./StagePanel";
import { FloatingMenu } from "../FloatingMenu";
import { StageSheet } from "./StageSheet";
import { SummaryDialog } from "./SummaryDialog";
import { errorMessage, todayISO } from "./UploadFields";

const STAGES: { key: StageType; short: string }[] = [
  { key: "PRE_DELIVERY_INSPECTION", short: "Inspection" },
  { key: "DELIVERY_RECEIVING", short: "Receiving" },
  { key: "INSTALLATION", short: "Installation" },
];
type Status = "done" | "next" | "locked";
const STAGE_ICON: Record<StageType, typeof Truck> = {
  PRE_DELIVERY_INSPECTION: ClipboardCheck,
  DELIVERY_RECEIVING: Truck,
  INSTALLATION: HardHat,
};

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

export function Badge({ text, tone, className }: { text: string; tone: Tone; className: string }) {
  return <span className={`items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ${TONE[tone]} ${className}`}>{text}</span>;
}

const emptyDraft = (): Draft => ({ date: todayISO(), personName: "", rows: [], photos: [], pdf: null });
const EASE = "ease-[cubic-bezier(.22,1,.36,1)]";

interface Props {
  elementId: string;
  elementBatch: string;
  fileBase: string;
  heading: ReactNode;
  onStatusChange: (status: ElementStatus) => void;
  /** Phone menu's Scan QR action. */
  onScan: () => void;
  /** The scanner is open; the Scan QR pill stays expanded under it. */
  scanning?: boolean;
}

export function StagesSection({ elementId, elementBatch, fileBase, heading, onStatusChange, onScan, scanning }: Props) {
  const [data, setData] = useState<ElementStagesDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sel, setSel] = useState<StageType | null>(null);
  const bandRef = useRef<HTMLDivElement>(null);
  const indRef = useRef<HTMLSpanElement>(null);
  const windowRef = useRef<HTMLDivElement>(null);
  const slideRefs = useRef<(HTMLElement | null)[]>([]);
  const placed = useRef(false);
  // Unsaved drafts for new stages, and optimistic copies of saved records while a save is in flight.
  const [local, setLocal] = useState<Partial<Record<StageType, Draft>>>({});
  const [saving, setSaving] = useState<StageType | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  // From the server: admins, editors, and users listed in this project's clients.
  const canEdit = !!data?.canEdit;
  // Phone stage sheet: the stage stays set while it closes so the exit animation keeps its content.
  const [sheetStage, setSheetStage] = useState<StageType>(STAGES[0].key);
  const [sheetOpen, setSheetOpen] = useState(false);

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

  // First load picks the step: editors land on the next stage to record, clients on the latest recorded one.
  useEffect(() => {
    if (!data || sel) return;
    const latest = [...STAGES].reverse().find((s) => data.records[s.key]);
    const next = canEdit ? STAGES.find((s) => !data.records[s.key] && data.allowed[s.key].canSave) : undefined;
    setSel((next ?? latest ?? STAGES[0]).key);
  }, [data, sel, canEdit]);

  // Underline under the selected step and the window height follow layout changes (resize, batches added).
  const idx = STAGES.findIndex((s) => s.key === sel);
  useLayoutEffect(() => {
    const band = bandRef.current, ind = indRef.current, win = windowRef.current, slide = slideRefs.current[idx];
    if (!band || !ind || !win || !slide) return;
    slideRefs.current.forEach((el, i) => {
      el?.toggleAttribute("inert", i !== idx);
      el?.setAttribute("aria-hidden", String(i !== idx));
    });
    const place = () => {
      win.style.height = `${slide.offsetHeight}px`;
      const step = band.querySelector<HTMLElement>('[aria-current="step"]');
      if (!step) return;
      // The highlight fills the whole selected tab, down to the band's bottom edge.
      const o = band.getBoundingClientRect(), r = step.getBoundingClientRect();
      ind.style.transform = `translateX(${r.left - o.left}px)`;
      ind.style.width = `${r.width}px`;
      ind.style.top = `${r.top - o.top}px`;
      ind.style.height = `${o.bottom - r.top}px`;
    };
    // No glide on first paint.
    if (!placed.current) ind.style.transition = "none";
    place();
    if (!placed.current) {
      ind.getBoundingClientRect();
      ind.style.transition = "";
      placed.current = true;
    }
    const ro = new ResizeObserver(place);
    ro.observe(slide);
    ro.observe(band);
    return () => ro.disconnect();
  }, [idx, data]);

  let progress = "";
  const hasRecords = !!data && STAGES.some((s) => data.records[s.key]);
  if (data) {
    const recorded = STAGES.filter((s) => data.records[s.key]).length;
    const next = STAGES.find((s) => !data.records[s.key]);
    progress = next ? `${recorded} of 3 stages recorded. Next: ${STAGE_META[next.key].name}.` : "All three stages have been recorded.";
  }

  const status = data ? STAGES.map(({ key }): Status => (data.records[key] ? "done" : data.allowed[key].canSave ? "next" : "locked")) : [];

  // Header text, badge and form for one stage; the in-page step slides and the phone stage sheet both render it.
  const stageView = (i: number) => {
    const { key } = STAGES[i];
    const m = STAGE_META[key];
    const record = data!.records[key];
    const prev = i > 0 ? STAGE_META[STAGES[i - 1].key].name : "";
    const canDraft = !record && canEdit && status[i] === "next";
    let meta: string;
    let badge: { text: string; tone: Tone } | null = null;
    let content: ReactNode;
    if (record || canDraft) {
      const rec = local[key] ?? (record ? fromRecord(record) : emptyDraft());
      const n = rec.rows.length;
      badge = record ? stageBadge(key, rec) : n ? { text: "Draft", tone: "info" } : null;
      meta = record
        ? `${fmtDate(rec.date)}${rec.personName ? ` by ${rec.personName}` : ""}`
        : n ? `Draft with ${n} ${m.noun}${n > 1 ? "s" : ""}, not saved yet` : "Not yet recorded";
      content = (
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
      );
    } else {
      const locked = status[i] === "locked";
      meta = locked ? `Available after ${prev}` : "Not yet recorded";
      content = <p className={`${PANEL} text-[13px] text-brand-muted`}>{locked ? `Available after ${prev}.` : "This stage hasn't been recorded yet."}</p>;
    }
    return { meta, badge, content };
  };

  let body: ReactNode;
  if (error) body = <p role="alert" className="p-5 text-sm text-red-600">{error}</p>;
  else if (!data || !sel) body = <div aria-busy="true" aria-label="Loading stage records" className="grid gap-3 p-5">{[0, 1, 2].map((i) => <div key={i} className="h-11 animate-pulse rounded-xl bg-brand-border/30" />)}</div>;
  else {
    const steps = STAGES.map(({ key, short }, i) => {
      const m = STAGE_META[key];
      const st = status[i];
      const isSel = key === sel;
      const record = data.records[key];
      const badge = record ? stageBadge(key, local[key] ?? fromRecord(record)) : null;
      const line = st === "done" && status[i + 1] === "done" ? "bg-brand-primary" : st === "done" && status[i + 1] === "next" ? "bg-gradient-to-r from-brand-primary to-brand-border/60" : "bg-brand-border/60";
      const circle =
        st === "done" ? "bg-brand-primary text-white"
        : st === "locked" ? "border border-brand-border bg-[#f5f7fc] text-[#9aa8c0]"
        : isSel ? "bg-brand-primary text-white" : "border-2 border-brand-primary bg-white text-brand-primary";
      const nameTone = isSel ? "font-bold text-brand-primary" : st === "done" ? "text-brand-primary" : st === "locked" ? "text-[#8a97ae]" : "text-brand-muted";
      return (
        <li key={key} className="relative flex min-w-0">
          {i < STAGES.length - 1 && <span aria-hidden className={`absolute left-[calc(50%+24px)] right-[calc(-50%+24px)] pointer-events-none top-[30px] z-[2] h-0.5 rounded-sm sm:left-[calc(50%+26px)] sm:right-[calc(-50%+26px)] sm:top-[38px] ${line}`} />}
          <button
            type="button"
            disabled={st === "locked"}
            aria-current={isSel ? "step" : undefined}
            onClick={() => setSel(key)}
            className={`group relative grid flex-1 content-start justify-items-center gap-1.5 px-1 py-3 text-center transition-colors cursor-pointer disabled:cursor-default focus-visible:outline-2 focus-visible:-outline-offset-[3px] focus-visible:outline-brand-primary sm:gap-3 sm:px-4 sm:py-5 ${isSel || st === "locked" ? "" : "hover:bg-[#f5f7fc]"}`}
          >
            <span className={`relative z-[3] grid h-9 w-9 place-items-center rounded-full text-sm font-bold ${isSel ? "shadow-[0_0_0_4px_var(--brand-primary-soft)]" : st === "locked" ? "shadow-[0_0_0_4px_#fbfcfe]" : "shadow-[0_0_0_4px_#fbfcfe] group-hover:shadow-[0_0_0_4px_#f5f7fc]"} transition-shadow ${circle}`}>
              {st === "done" ? <Check className="h-4 w-4" aria-hidden /> : st === "locked" ? <Lock className="h-4 w-4" aria-hidden /> : i + 1}
            </span>
            <span className="grid min-w-0 justify-items-center gap-1">
              <span className={`text-[12.5px] font-semibold leading-[1.3] sm:text-sm ${nameTone}`}>
                <span className="hidden sm:inline">{m.name}</span>
                <span className="sm:hidden">{short}</span>
              </span>
              <span className={`hidden text-[12.5px] tabular-nums sm:block ${st === "locked" ? "text-[#8a97ae]" : "text-brand-muted"}`}>
                {record ? fmtDate(record.date) : st === "locked" && i > 0 ? `After ${STAGES[i - 1].short}` : "Not yet recorded"}
              </span>
              {badge && <Badge {...badge} className="hidden sm:inline-flex" />}
            </span>
          </button>
        </li>
      );
    });

    const slides = STAGES.map(({ key }, i) => {
      const m = STAGE_META[key];
      const { meta, badge, content } = stageView(i);
      return (
        <section key={key} ref={(el) => { slideRefs.current[i] = el; }} aria-label={m.name} className="min-w-0 flex-[0_0_100%]">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-4 pt-4 sm:hidden">
            <div>
              <h3 className="text-base font-bold text-brand-primary">{m.name}</h3>
              <p className="mt-0.5 text-[12.5px] text-brand-muted">{meta}</p>
            </div>
            {badge && <Badge {...badge} className="inline-flex" />}
          </div>
          {content}
        </section>
      );
    });

    body = (
      <>
        <div ref={bandRef} className="relative rounded-t-2xl border-b border-brand-border/40 bg-[#fbfcfe]">
          <ol aria-label="Stages" className="relative z-[1] m-0 grid list-none grid-cols-3 p-0">{steps}</ol>
          <span ref={indRef} aria-hidden className={`pointer-events-none absolute left-0 top-0 z-0 w-0 border-b-[3px] border-brand-primary bg-brand-soft transition-[transform,width,top,height] duration-[380ms] ${EASE} motion-reduce:transition-none`} />
        </div>
        <div ref={windowRef} className={`overflow-hidden transition-[height] duration-[420ms] ${EASE} motion-reduce:transition-none`}>
          <div className={`flex items-start transition-transform duration-[420ms] ${EASE} motion-reduce:transition-none`} style={{ transform: `translateX(-${idx * 100}%)` }}>
            {slides}
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="mb-4">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">{heading}</div>
          <button
            type="button"
            onClick={() => setSummaryOpen(true)}
            disabled={!hasRecords}
            aria-haspopup="dialog"
            title={hasRecords ? undefined : "Record a stage to see the summary"}
            className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-brand-border bg-white px-3 sm:px-4 text-sm font-medium text-brand-primary transition-colors hover:bg-[#f5f7fc] cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-white"
          >
            <Table2 className="h-4 w-4" aria-hidden />
            Summary
          </button>
        </div>
        <p className="mt-1 text-sm text-brand-muted">{progress || "Pre-delivery inspection, delivery receiving and installation."}</p>
      </div>
      <div className="divide-y divide-brand-border/40 overflow-hidden rounded-2xl border border-brand-border/60 bg-white shadow-sm">{body}</div>
      <SummaryDialog open={summaryOpen} elementId={elementId} fileBase={fileBase} onClose={() => setSummaryOpen(false)} />
      <FloatingMenu
        items={[
          ...(data && !error
            ? STAGES.map(({ key, short }, i) => {
                const st = status[i];
                return {
                  key,
                  label: short,
                  hint: st === "done" ? "Recorded" : st === "locked" ? `Locked until ${STAGES[i - 1]?.short ?? ""}` : "In progress",
                  // Same navy glass as the menu pill for every stage; the icon says which stage, the badge its state.
                  tile: "bg-gradient-to-br from-[#26329c] to-[#121a63] text-white",
                  icon: (() => { const Icon = STAGE_ICON[key]; return <Icon className="h-[22px] w-[22px]" strokeWidth={1.9} />; })(),
                  badge: st === "done" ? <span className="grid h-full w-full place-items-center rounded-full bg-green-500 text-white"><Check className="h-3 w-3" strokeWidth={3.25} /></span>
                    : st === "locked" ? <span className="grid h-full w-full place-items-center rounded-full bg-[#64708c] text-white"><Lock className="h-2.5 w-2.5" strokeWidth={2.75} /></span>
                    : <span className="grid h-full w-full place-items-center rounded-full bg-brand-secondary text-white"><Clock3 className="h-3 w-3" strokeWidth={2.75} /></span>,
                  onSelect: () => {
                    if (st !== "locked") setSel(key);
                    setSheetStage(key);
                    setSheetOpen(true);
                  },
                };
              })
            : []),
          // Only once something is recorded: the menu has no disabled state, and an empty summary says nothing.
          ...(hasRecords
            ? [{ key: "summary", label: "Summary", tile: "bg-gradient-to-br from-[#26329c] to-[#121a63] text-white", icon: <Table2 className="h-[22px] w-[22px]" strokeWidth={1.9} />, closesMenu: true, onSelect: () => setSummaryOpen(true) }]
            : []),
        ]}
        action={{ label: "Scan QR", icon: <QrCode className="h-5 w-5" strokeWidth={2} />, onSelect: onScan, active: scanning }}
      />
      {data && !error && (
        <>
          {(() => {
            const i = STAGES.findIndex((x) => x.key === sheetStage);
            const { meta, badge, content } = stageView(i);
            return (
              <StageSheet
                open={sheetOpen}
                title={STAGE_META[sheetStage].name}
                meta={meta}
                badge={badge ? <Badge {...badge} className="inline-flex" /> : undefined}
                onClose={() => setSheetOpen(false)}
              >
                {content}
              </StageSheet>
            );
          })()}
        </>
      )}
    </>
  );
}
