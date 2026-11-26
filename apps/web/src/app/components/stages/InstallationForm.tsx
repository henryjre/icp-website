import { useState } from "react";
import { formatInstallationLocation } from "@icp/shared";
import type { CardinalDirection, InstallationRowDTO } from "@icp/shared";
import type { StageFormProps } from "./StagesSection";
import { AddRowButton, Field, FormGroup, RemoveRowButton, RowCard, SavedMeta, StageFooter, fieldCls, nextRowId, todayISO, useStageActions } from "./UploadFields";
import { toast } from "../Toast";

interface Row { uid: string; batch: string; catchBasinNumber: string; direction: CardinalDirection; isEndPart: boolean; remarks: string }

export function InstallationForm({ elementId, record, canEdit, canDelete, defaultBatch, onSaved }: StageFormProps) {
  const [date, setDate] = useState(record?.date.slice(0, 10) ?? todayISO());
  const blank = (): Row => ({ uid: nextRowId(), batch: defaultBatch, catchBasinNumber: "", direction: "N", isEndPart: false, remarks: "" });
  const [rows, setRows] = useState<Row[]>(
    record
      ? (record.rows as InstallationRowDTO[]).map((r) => ({ uid: nextRowId(), batch: r.batch, catchBasinNumber: r.catchBasinNumber, direction: r.direction, isEndPart: r.isEndPart, remarks: r.remarks ?? "" }))
      : [blank()],
  );
  const { saving, save, remove } = useStageActions(elementId, "INSTALLATION", onSaved);
  const setRow = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!date) return void toast.error("Installation date is required.");
    if (rows.some((r) => !r.batch.trim() || !r.catchBasinNumber.trim())) return void toast.error("Each row needs a batch and a catch basin number.");
    void save({
      date,
      rows: rows.map((r) => ({
        batch: r.batch.trim(),
        catchBasinNumber: r.catchBasinNumber.trim(),
        direction: r.direction,
        isEndPart: r.isEndPart,
        remarks: r.remarks.trim() || undefined,
      })),
    });
  };

  return (
    <form onSubmit={submit} className="space-y-6">
      <SavedMeta record={record} />
      <fieldset disabled={!canEdit} className="space-y-6 min-w-0">
        <FormGroup title="Details">
          <div className="sm:max-w-xs">
            <Field label="Installation Date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={fieldCls} /></Field>
          </div>
        </FormGroup>
        <FormGroup title="Installation Location" hint={canEdit ? "One row per batch. End parts get an E after the catch basin number." : undefined}>
          <div className="space-y-3">
            {rows.map((r, i) => {
              const cb = r.catchBasinNumber.trim();
              return (
                <RowCard key={r.uid}>
                  <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_7rem_auto]">
                    <Field label="Batch"><input value={r.batch} onChange={(e) => setRow(i, { batch: e.target.value })} className={fieldCls} /></Field>
                    <Field label="Catch Basin No."><input value={r.catchBasinNumber} onChange={(e) => setRow(i, { catchBasinNumber: e.target.value })} className={fieldCls} /></Field>
                    <Field label="Direction">
                      <select value={r.direction} onChange={(e) => setRow(i, { direction: e.target.value as CardinalDirection })} className={fieldCls}>
                        {(["N", "E", "S", "W"] as const).map((d) => <option key={d}>{d}</option>)}
                      </select>
                    </Field>
                    {canEdit && rows.length > 1 ? <RemoveRowButton onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))} /> : <span className="hidden sm:block" />}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] sm:items-end">
                    <div className="flex min-h-11 items-center gap-3">
                      <label className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-brand-primary cursor-pointer">
                        <input type="checkbox" checked={r.isEndPart} onChange={(e) => setRow(i, { isEndPart: e.target.checked })} className="h-4 w-4 accent-brand-primary" /> End part
                      </label>
                      <span className="text-xs text-brand-muted">
                        Location <span className="ml-1 rounded-md bg-brand-soft px-2 py-1 font-semibold tabular-nums text-brand-primary">{cb ? formatInstallationLocation(cb, r.isEndPart) : "—"}</span>
                      </span>
                    </div>
                    <Field label="Remarks"><input value={r.remarks} onChange={(e) => setRow(i, { remarks: e.target.value })} className={fieldCls} /></Field>
                  </div>
                </RowCard>
              );
            })}
            {canEdit && <AddRowButton onClick={() => setRows((rs) => [...rs, blank()])} />}
          </div>
        </FormGroup>
      </fieldset>
      <StageFooter saving={saving} canEdit={canEdit} canDelete={canDelete} hasRecord={!!record} uploading={false} onDelete={remove} />
    </form>
  );
}
