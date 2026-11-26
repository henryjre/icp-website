import { useCallback, useEffect, useState } from "react";
import { ClipboardCheck, Table2, Truck, Wrench } from "lucide-react";
import type { ElementStagesDTO, ElementStatus, StageRecordDTO, StageType } from "@icp/shared";
import { apiClient } from "../../lib/api/client";
import { SlidingSectionTabs } from "../SlidingSectionTabs";
import type { SlidingSectionTab } from "../SlidingSectionTabs";
import { InspectionForm } from "./InspectionForm";
import { InstallationForm } from "./InstallationForm";
import { ReceivingForm } from "./ReceivingForm";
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
const TABS: SlidingSectionTab<Tab>[] = [
  { key: "PRE_DELIVERY_INSPECTION", label: "Pre-Delivery Inspection", mobileLabel: "Inspection", icon: ClipboardCheck },
  { key: "DELIVERY_RECEIVING", label: "Delivery Receiving", mobileLabel: "Receiving", icon: Truck },
  { key: "INSTALLATION", label: "Installation", mobileLabel: "Install", icon: Wrench },
  { key: "SUMMARY", label: "Summary", mobileLabel: "Summary", icon: Table2 },
];
const FORMS = { PRE_DELIVERY_INSPECTION: InspectionForm, DELIVERY_RECEIVING: ReceivingForm, INSTALLATION: InstallationForm };

interface Props {
  elementId: string;
  elementBatch: string;
  canEdit: boolean;
  onStatusChange: (status: ElementStatus) => void;
}

export function StagesSection({ elementId, elementBatch, canEdit, onStatusChange }: Props) {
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

  let body;
  if (error) body = <p className="text-sm text-red-600">{error}</p>;
  else if (!data) body = <p className="text-sm text-brand-muted">Loading...</p>;
  else if (tab === "SUMMARY") body = <p className="text-sm text-brand-muted">Summary sheet coming soon.</p>;
  else {
    const record = data.records[tab];
    const { canSave, canDelete } = data.allowed[tab];
    if (!record && !canSave) {
      const previous = STAGE_ORDER[STAGE_ORDER.indexOf(tab) - 1];
      body = <p className="text-sm text-brand-muted">Record {LABEL[previous]} first.</p>;
    } else if (!record && !canEdit) {
      body = <p className="text-sm text-brand-muted">Not yet recorded.</p>;
    } else {
      const Form = FORMS[tab];
      body = (
        <Form
          key={`${tab}-${record?.updatedAt ?? "new"}`}
          elementId={elementId}
          record={record}
          canEdit={canEdit && canSave}
          canDelete={canDelete}
          defaultBatch={elementBatch}
          onSaved={onSaved}
        />
      );
    }
  }

  return (
    <div>
      <div className="rounded-2xl border border-brand-border/60 bg-white overflow-hidden">
        <div className="border-b border-brand-border/40">
          <SlidingSectionTabs tabs={TABS} activeTab={tab} onTabChange={setTab} />
        </div>
        <div className="p-4 sm:p-6 min-w-0">{body}</div>
      </div>
    </div>
  );
}
