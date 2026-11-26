import { useState } from "react";
import type { ReceivingResult, ReceivingRowDTO, UploadedStageFileDTO } from "@icp/shared";
import type { StagePhotoValue } from "./UploadFields";
import type { StageFormProps } from "./StagesSection";
import { AddRowButton, Field, FormGroup, PdfField, PhotoField, RemoveRowButton, ResultToggle, RowCard, SavedMeta, StageFooter, fieldCls, nextRowId, toPhotoValue, todayISO, useStageActions, useUploadBusy } from "./UploadFields";
import { toast } from "../Toast";

interface Row { uid: string; batch: string; quantity: string; result: ReceivingResult; remarks: string }

export function ReceivingForm({ elementId, record, canEdit, canDelete, defaultBatch, onSaved }: StageFormProps) {
  const [date, setDate] = useState(record?.date.slice(0, 10) ?? todayISO());
  const [person, setPerson] = useState(record?.personName ?? "");
  const [photos, setPhotos] = useState<StagePhotoValue[]>(record?.photos.map(toPhotoValue) ?? []);
  const [pdf, setPdf] = useState<UploadedStageFileDTO | null>(record?.pdf ?? null);
  const { uploading, onBusyChange } = useUploadBusy();
  const blank = (): Row => ({ uid: nextRowId(), batch: defaultBatch, quantity: "", result: "PASSED", remarks: "" });
  const [rows, setRows] = useState<Row[]>(
    record
      ? (record.rows as ReceivingRowDTO[]).map((r) => ({ uid: nextRowId(), batch: r.batch, quantity: String(r.quantity), result: r.result, remarks: r.remarks ?? "" }))
      : [blank()],
  );
  const { saving, save, remove } = useStageActions(elementId, "DELIVERY_RECEIVING", onSaved);
  const setRow = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (uploading) return;
    if (!date || !person.trim()) return void toast.error("Delivery date and Received By are required.");
    for (const r of rows) {
      const qty = Number(r.quantity);
      if (!r.batch.trim() || !Number.isInteger(qty) || qty < 1) return void toast.error("Each row needs a batch and a quantity of 1 or more.");
    }
    void save({
      date,
      personName: person.trim(),
      photos,
      pdf,
      rows: rows.map((r) => ({ batch: r.batch.trim(), quantity: Number(r.quantity), result: r.result, remarks: r.remarks.trim() || undefined })),
    });
  };

  return (
    <form onSubmit={submit} className="space-y-6">
      <SavedMeta record={record} />
      <fieldset disabled={!canEdit} className="space-y-6 min-w-0">
        <FormGroup title="Details">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Delivery Date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={fieldCls} /></Field>
            <Field label="Received By"><input type="text" value={person} onChange={(e) => setPerson(e.target.value)} className={fieldCls} /></Field>
          </div>
          <PhotoField label="Delivery Documentation Photos" elementId={elementId} value={photos} onChange={setPhotos} onBusyChange={onBusyChange} canEdit={canEdit} />
        </FormGroup>

        <FormGroup title="Assessment" hint={canEdit ? "One row per delivered batch." : undefined}>
          <div className="space-y-3">
            {rows.map((r, i) => (
              <RowCard key={r.uid} tone={r.result === "WITH_DAMAGE" ? "warn" : undefined}>
                <div className="grid grid-cols-[minmax(0,1fr)_6rem] items-end gap-3 sm:grid-cols-[minmax(0,1fr)_6rem_auto_auto]">
                  <Field label="Batch"><input value={r.batch} onChange={(e) => setRow(i, { batch: e.target.value })} className={fieldCls} /></Field>
                  <Field label="Qty"><input type="number" min={1} value={r.quantity} onChange={(e) => setRow(i, { quantity: e.target.value })} className={`${fieldCls} tabular-nums`} /></Field>
                  <ResultToggle
                    name={`recv-result-${r.uid}`}
                    value={r.result}
                    onChange={(v: ReceivingResult) => setRow(i, { result: v })}
                    options={[{ value: "PASSED", label: "Passed", tone: "pass" }, { value: "WITH_DAMAGE", label: "With Damage", tone: "warn" }]}
                  />
                  {canEdit && rows.length > 1 ? <RemoveRowButton onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))} /> : <span className="hidden sm:block" />}
                </div>
                <Field label="Remarks"><input value={r.remarks} onChange={(e) => setRow(i, { remarks: e.target.value })} className={fieldCls} /></Field>
              </RowCard>
            ))}
            {canEdit && <AddRowButton onClick={() => setRows((rs) => [...rs, blank()])} />}
          </div>
        </FormGroup>

        <FormGroup title="Attachment">
          <PdfField label="Delivery Receipt (PDF)" elementId={elementId} value={pdf} onChange={setPdf} onBusyChange={onBusyChange} existing={record?.document && record.pdf ? { id: record.document.id, s3Key: record.pdf.s3Key } : null} canEdit={canEdit} />
        </FormGroup>
      </fieldset>
      <StageFooter saving={saving} canEdit={canEdit} canDelete={canDelete} hasRecord={!!record} uploading={uploading} onDelete={remove} />
    </form>
  );
}
