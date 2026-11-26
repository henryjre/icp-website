import { useCallback, useEffect, useState } from "react";
import { ClipboardCheck, Table2, Truck, Wrench } from "lucide-react";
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
  const previousOf = (stage: StageType) => LABEL[STAGE_ORDER[STAGE_ORDER.indexOf(stage) - 1]];
  const tabs = BASE_TABS.map((t) =>
    t.key !== "SUMMARY" && locked(t.key) ? { ...t, disabled: true, title: `Record ${previousOf(t.key)} first.` } : t,
  );

  // Stage forms stay mounted (just hidden) so switching tabs keeps unsaved edits.
  const stageBody = (stage: StageType) => {
    const record = data!.records[stage];
    const { canSave, canDelete } = data!.allowed[stage];
    if (!record && !canSave) return <p className="text-sm text-brand-muted">Record {previousOf(stage)} first.</p>;
    if (!record && !canEdit) return <p className="text-sm text-brand-muted">Not yet recorded.</p>;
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
  if (error) body = <p className="text-sm text-red-600">{error}</p>;
  else if (!data) body = <p className="text-sm text-brand-muted">Loading...</p>;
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
        {tabs.some((t) => t.disabled) && (
          <div className="border-b border-brand-border/40 px-4 py-2 text-xs text-brand-muted">
            {tabs.filter((t) => t.disabled).map((t) => (
              <p key={t.key}>{t.label}: {t.title}</p>
            ))}
          </div>
        )}
        <div className="p-4 sm:p-6 min-w-0">{body}</div>
      </div>
    </div>
  );
}
