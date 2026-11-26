import { useState } from "react";
import { Plus, X } from "lucide-react";
import type { InspectionResult, InspectionRowDTO, UploadedStageFileDTO } from "@icp/shared";
import type { StagePhotoValue } from "./UploadFields";
import type { StageFormProps } from "./StagesSection";
import { Field, PdfField, PhotoField, ResultGroup, StageFooter, fieldCls, nextRowId, toPhotoValue, todayISO, useStageActions, useUploadBusy } from "./UploadFields";
import { toast } from "../Toast";

interface Row {
  uid: string;
  batch: string;
  quantity: string;
  result: InspectionResult;
  observedDamage: string;
  repairDate: string;
  repairPhotos: StagePhotoValue[];
}

export function InspectionForm({ elementId, record, canEdit, canDelete, defaultBatch, onSaved }: StageFormProps) {
  const [date, setDate] = useState(record?.date.slice(0, 10) ?? todayISO());
  const [person, setPerson] = useState(record?.personName ?? "");
  const [photos, setPhotos] = useState<StagePhotoValue[]>(record?.photos.map(toPhotoValue) ?? []);
  const [pdf, setPdf] = useState<UploadedStageFileDTO | null>(record?.pdf ?? null);
  const { uploading, onBusyChange } = useUploadBusy();
  const blank = (): Row => ({ uid: nextRowId(), batch: defaultBatch, quantity: "", result: "PASSED", observedDamage: "", repairDate: "", repairPhotos: [] });
  const [rows, setRows] = useState<Row[]>(
    record
      ? (record.rows as InspectionRowDTO[]).map((r) => ({
          uid: nextRowId(),
          batch: r.batch,
          quantity: String(r.quantity),
          result: r.result,
          observedDamage: r.observedDamage ?? "",
          repairDate: r.repairDate?.slice(0, 10) ?? "",
          repairPhotos: r.repairPhotos.map(toPhotoValue),
        }))
      : [blank()],
  );
  const { saving, save, remove } = useStageActions(elementId, "PRE_DELIVERY_INSPECTION", onSaved);
  const setRow = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (uploading) return;
    if (!date || !person.trim()) return void toast.error("Inspection date and Inspected By are required.");
    for (const r of rows) {
      const qty = Number(r.quantity);
      if (!r.batch.trim() || !Number.isInteger(qty) || qty < 1) return void toast.error("Each row needs a batch and a quantity of 1 or more.");
      if (r.result === "FAILED" && !r.observedDamage.trim()) return void toast.error("Describe the observed damage for failed rows.");
    }
    void save({
      date,
      personName: person.trim(),
      photos,
      pdf,
      rows: rows.map((r) => ({
        batch: r.batch.trim(),
        quantity: Number(r.quantity),
        result: r.result,
        ...(r.result === "FAILED"
          ? { observedDamage: r.observedDamage.trim(), repairDate: r.repairDate || undefined, repairPhotos: r.repairPhotos }
          : { repairPhotos: [] }),
      })),
    });
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      <fieldset disabled={!canEdit} className="space-y-5 min-w-0">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Inspection Date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={fieldCls} /></Field>
          <Field label="Inspected By"><input type="text" value={person} onChange={(e) => setPerson(e.target.value)} className={fieldCls} /></Field>
        </div>
        <PhotoField label="Post-Fabrication Photos" elementId={elementId} value={photos} onChange={setPhotos} onBusyChange={onBusyChange} canEdit={canEdit} />

        <div className="space-y-3">
          <span className="block text-xs font-semibold text-brand-muted uppercase tracking-wide">Assessment</span>
          {rows.map((r, i) => (
            <div key={r.uid} className="rounded-xl border border-brand-border bg-white p-3 space-y-3">
              <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end">
                <Field label="Batch"><input value={r.batch} onChange={(e) => setRow(i, { batch: e.target.value })} className={fieldCls} /></Field>
                <Field label="Qty"><input type="number" min={1} value={r.quantity} onChange={(e) => setRow(i, { quantity: e.target.value })} className={fieldCls} /></Field>
                <ResultGroup>
                  {(["PASSED", "FAILED"] as const).map((v) => (
                    <label key={v} className="inline-flex items-center gap-1.5">
                      <input type="radio" name={`insp-result-${r.uid}`} checked={r.result === v} onChange={() => setRow(i, { result: v })} />
                      {v === "PASSED" ? "Passed" : "Failed"}
                    </label>
                  ))}
                </ResultGroup>
                {canEdit && rows.length > 1 && (
                  <button type="button" aria-label="Remove batch" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))} className="flex min-h-11 min-w-11 items-center justify-center rounded-xl text-brand-muted hover:text-red-600 cursor-pointer">
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
              {r.result === "FAILED" && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Observed Damage"><input value={r.observedDamage} onChange={(e) => setRow(i, { observedDamage: e.target.value })} className={fieldCls} /></Field>
                  <Field label="Repair Date"><input type="date" value={r.repairDate} onChange={(e) => setRow(i, { repairDate: e.target.value })} className={fieldCls} /></Field>
                  <div className="sm:col-span-2">
                    <PhotoField label="Post-Repair Photos" elementId={elementId} value={r.repairPhotos} onChange={(f) => setRow(i, { repairPhotos: f })} onBusyChange={onBusyChange} canEdit={canEdit} />
                  </div>
                </div>
              )}
            </div>
          ))}
          {canEdit && (
            <button type="button" onClick={() => setRows((rs) => [...rs, blank()])} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-brand-primary cursor-pointer">
              <Plus className="h-4 w-4" /> Add batch
            </button>
          )}
        </div>

        <PdfField label="RIN / Inspection Sheet (PDF)" elementId={elementId} value={pdf} onChange={setPdf} onBusyChange={onBusyChange} existing={record?.document && record.pdf ? { id: record.document.id, s3Key: record.pdf.s3Key } : null} canEdit={canEdit} />
      </fieldset>
      <StageFooter saving={saving} canEdit={canEdit} canDelete={canDelete} hasRecord={!!record} uploading={uploading} onDelete={remove} />
    </form>
  );
}
