import { useState } from "react";
import { Plus, X } from "lucide-react";
import { formatInstallationLocation } from "@icp/shared";
import type { CardinalDirection, InstallationRowDTO } from "@icp/shared";
import type { StageFormProps } from "./StagesSection";
import { Field, StageFooter, fieldCls, nextRowId, todayISO, useStageActions } from "./UploadFields";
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
      photos: [],
      pdf: null,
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
    <form onSubmit={submit} className="space-y-5">
      <fieldset disabled={!canEdit} className="space-y-5 min-w-0">
        <div className="sm:max-w-xs">
          <Field label="Installation Date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={fieldCls} /></Field>
        </div>
        <div className="space-y-3">
          <span className="block text-xs font-semibold text-brand-muted uppercase tracking-wide">Installation Location</span>
          {rows.map((r, i) => (
            <div key={r.uid} className="rounded-xl border border-brand-border bg-white p-3">
              <div className="grid gap-3 sm:grid-cols-[1fr_1.2fr_auto_auto_2fr_auto] sm:items-end">
                <Field label="Batch"><input value={r.batch} onChange={(e) => setRow(i, { batch: e.target.value })} className={fieldCls} /></Field>
                <Field label="Catch Basin No."><input value={r.catchBasinNumber} onChange={(e) => setRow(i, { catchBasinNumber: e.target.value })} className={fieldCls} /></Field>
                <Field label="Direction">
                  <select value={r.direction} onChange={(e) => setRow(i, { direction: e.target.value as CardinalDirection })} className={fieldCls}>
                    {(["N", "E", "S", "W"] as const).map((d) => <option key={d}>{d}</option>)}
                  </select>
                </Field>
                <div className="flex min-h-11 items-center gap-3 text-sm">
                  <label className="inline-flex items-center gap-1.5">
                    <input type="checkbox" checked={r.isEndPart} onChange={(e) => setRow(i, { isEndPart: e.target.checked })} /> End part
                  </label>
                  <span className="rounded-lg bg-brand-soft px-2 py-1 text-xs font-semibold text-brand-primary">
                    {r.catchBasinNumber.trim() ? formatInstallationLocation(r.catchBasinNumber.trim(), r.isEndPart) : "-"}
                  </span>
                </div>
                <Field label="Remarks"><input value={r.remarks} onChange={(e) => setRow(i, { remarks: e.target.value })} className={fieldCls} /></Field>
                {canEdit && rows.length > 1 && (
                  <button type="button" aria-label="Remove batch" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))} className="flex min-h-11 min-w-11 items-center justify-center rounded-xl text-brand-muted hover:text-red-600 cursor-pointer">
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          ))}
          {canEdit && (
            <button type="button" onClick={() => setRows((rs) => [...rs, blank()])} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-brand-primary cursor-pointer">
              <Plus className="h-4 w-4" /> Add batch
            </button>
          )}
        </div>
      </fieldset>
      <StageFooter saving={saving} canEdit={canEdit} canDelete={canDelete} hasRecord={!!record} uploading={false} onDelete={remove} />
    </form>
  );
}
