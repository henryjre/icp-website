import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { ArrowRight, CheckCircle2, ClipboardCheck, Lock, Table2, Truck, Wrench } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ElementStagesDTO, ElementStatus, StageRecordDTO, StageType } from "@icp/shared";
import { apiClient } from "../../lib/api/client";
import { SlidingSectionTabs } from "../SlidingSectionTabs";
import type { SlidingSectionTab } from "../SlidingSectionTabs";
import { InspectionForm } from "./InspectionForm";
import { InstallationForm } from "./InstallationForm";
import { ReceivingForm } from "./ReceivingForm";
import { SummaryPreview } from "./SummaryPreview";
import { errorMessage } from "./UploadFields";

export interface StageFormProps {
  elementId: string;
  record?: StageRecordDTO;
  canEdit: boolean;
  canDelete: boolean;
  defaultBatch: string;
  onSaved: (status: ElementStatus) => void;
}

type Tab = StageType | "SUMMARY";

const STAGE_ORDER: StageType[] = ["PRE_DELIVERY_INSPECTION", "DELIVERY_RECEIVING", "INSTALLATION"];
const LABEL: Record<StageType, string> = {
  PRE_DELIVERY_INSPECTION: "Pre-Delivery Inspection",
  DELIVERY_RECEIVING: "Delivery Receiving",
  INSTALLATION: "Installation",
};
const BASE_TABS: SlidingSectionTab<Tab>[] = [
  { key: "PRE_DELIVERY_INSPECTION", label: "Pre-Delivery Inspection", mobileLabel: "Inspection", icon: ClipboardCheck },
  { key: "DELIVERY_RECEIVING", label: "Delivery Receiving", mobileLabel: "Receiving", icon: Truck },
  { key: "INSTALLATION", label: "Installation", mobileLabel: "Install", icon: Wrench },
  { key: "SUMMARY", label: "Summary", mobileLabel: "Summary", icon: Table2 },
];
const FORMS = { PRE_DELIVERY_INSPECTION: InspectionForm, DELIVERY_RECEIVING: ReceivingForm, INSTALLATION: InstallationForm };
const FORM_ICON: Record<StageType, LucideIcon> = { PRE_DELIVERY_INSPECTION: ClipboardCheck, DELIVERY_RECEIVING: Truck, INSTALLATION: Wrench };

function EmptyStage({ icon: Icon, title, text, children }: { icon: LucideIcon; title: string; text: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-4 py-10 text-center">
      <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-soft text-brand-secondary"><Icon className="h-5 w-5" /></span>
      <h4 className="mt-3 text-sm font-semibold text-brand-primary">{title}</h4>
      <p className="mt-1 max-w-sm text-sm text-brand-muted">{text}</p>
      {children}
    </div>
  );
}

interface Props {
  elementId: string;
  elementBatch: string;
  fileBase: string;
  canEdit: boolean;
  onStatusChange: (status: ElementStatus) => void;
}

export function StagesSection({ elementId, elementBatch, fileBase, canEdit, onStatusChange }: Props) {
  const [data, setData] = useState<ElementStagesDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("PRE_DELIVERY_INSPECTION");

  const load = useCallback(async () => {
    try {
      setData(await apiClient.getElementStages(elementId));
      setError(null);
    } catch (err) {
      setError(errorMessage(err, "Unable to load stage records."));
    }
  }, [elementId]);
  useEffect(() => { void load(); }, [load]);

  const onSaved = (status: ElementStatus) => {
    onStatusChange(status);
    void load();
  };

  const locked = (stage: StageType) => !!data && !data.records[stage] && !data.allowed[stage].canSave;
  const previousStage = (stage: StageType) => STAGE_ORDER[STAGE_ORDER.indexOf(stage) - 1];
  const previousOf = (stage: StageType) => LABEL[previousStage(stage)];
  // Tab icons carry each stage's state: check = recorded, lock = waiting on the previous stage.
  const tabs = BASE_TABS.map((t) => {
    if (t.key === "SUMMARY" || !data) return t;
    if (data.records[t.key]) return { ...t, icon: CheckCircle2, title: `${t.label}: recorded` };
    if (locked(t.key)) return { ...t, icon: Lock, disabled: true, title: `Record ${previousOf(t.key)} first.` };
    return t;
  });

  // Stage forms stay mounted (just hidden) so switching tabs keeps unsaved edits.
  const stageBody = (stage: StageType) => {
    const record = data!.records[stage];
    const { canSave, canDelete } = data!.allowed[stage];
    if (!record && !canSave) {
      return (
        <EmptyStage icon={Lock} title={`Record ${previousOf(stage)} first`} text={`${LABEL[stage]} opens once ${previousOf(stage)} is saved.`}>
          <button type="button" onClick={() => setTab(previousStage(stage))} className="mt-4 inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-brand-border px-4 text-sm font-semibold text-brand-primary hover:bg-brand-soft cursor-pointer">
            Go to {previousOf(stage)} <ArrowRight className="h-4 w-4" />
          </button>
        </EmptyStage>
      );
    }
    if (!record && !canEdit) return <EmptyStage icon={FORM_ICON[stage]} title="Not yet recorded" text={`${LABEL[stage]} details appear here once the site team saves them.`} />;
    const Form = FORMS[stage];
    return (
      <Form
        key={`${stage}-${record?.updatedAt ?? "new"}`}
        elementId={elementId}
        record={record}
        canEdit={canEdit && canSave}
        canDelete={canDelete}
        defaultBatch={elementBatch}
        onSaved={onSaved}
      />
    );
  };

  let body;
  if (error) body = <p role="alert" className="text-sm text-red-600">{error}</p>;
  else if (!data) body = <div aria-busy="true" aria-label="Loading stage records" className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-11 animate-pulse rounded-xl bg-brand-border/30" />)}</div>;
  else {
    body = (
      <>
        {STAGE_ORDER.map((stage) => (
          <div key={stage} hidden={tab !== stage}>{stageBody(stage)}</div>
        ))}
        {tab === "SUMMARY" && <SummaryPreview elementId={elementId} fileBase={fileBase} />}
      </>
    );
  }

  return (
    <div>
      <div className="rounded-2xl border border-brand-border/60 bg-white overflow-hidden">
        <div className="border-b border-brand-border/40">
          <SlidingSectionTabs tabs={tabs} activeTab={tab} onTabChange={setTab} />
        </div>
        <div className="p-4 sm:p-6 min-w-0">{body}</div>
      </div>
    </div>
  );
}
