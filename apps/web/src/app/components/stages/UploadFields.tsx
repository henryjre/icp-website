import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { FileText, Loader2, Plus, Trash2, X } from "lucide-react";
import type {
  ElementStatus,
  SaveInspectionRequestDTO,
  SaveInstallationRequestDTO,
  SaveReceivingRequestDTO,
  StagePhotoDTO,
  StageType,
  UploadedStageFileDTO,
} from "@icp/shared";
import { ApiClientError, apiClient } from "../../lib/api/client";
import { MAX_DOCUMENT_UPLOAD_SIZE_BYTES } from "../../lib/documents";
import { getUploadErrorMessage, uploadToPresignedUrl } from "../../lib/uploads";
import { toast } from "../Toast";

export const fieldCls =
  "mt-1 min-h-11 w-full border border-brand-border rounded-xl px-4 py-2.5 text-sm bg-[#f5f7fc] focus:outline-none focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/20 transition disabled:opacity-70";
export const labelCls = "block text-xs font-semibold text-brand-muted uppercase tracking-wide";
export const MAX_PHOTOS = 10;

export function errorMessage(err: unknown, fallback: string) {
  return err instanceof ApiClientError ? err.message : fallback;
}

async function uploadFile(elementId: string, file: File, kind: "photo" | "pdf"): Promise<UploadedStageFileDTO | null> {
  const mimeType = file.type || "application/octet-stream";
  if (kind === "photo" ? !mimeType.startsWith("image/") : mimeType !== "application/pdf") {
    toast.error(kind === "photo" ? `${file.name} is not an image.` : "Document must be a PDF.");
    return null;
  }
  if (file.size > MAX_DOCUMENT_UPLOAD_SIZE_BYTES) {
    toast.error(`File too large: ${file.name}. Max size is 25 MB.`);
    return null;
  }
  try {
    const upload = await apiClient.createStageUploadUrl(elementId, {
      fileName: file.name,
      mimeType,
      sizeBytes: file.size,
      kind,
    });
    await uploadToPresignedUrl(upload.uploadUrl, file);
    return { s3Key: upload.s3Key, name: file.name, mimeType, sizeBytes: file.size };
  } catch (err) {
    toast.error(errorMessage(err, getUploadErrorMessage(err, kind === "photo" ? "photo" : "PDF")));
    return null;
  }
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className={labelCls}>{label}</span>
      {children}
    </label>
  );
}

interface PhotoFieldProps {
  label: string;
  elementId: string;
  value: UploadedStageFileDTO[];
  onChange: (files: UploadedStageFileDTO[]) => void;
  existing?: StagePhotoDTO[];
  canEdit: boolean;
}

export function PhotoField({ label, elementId, value, onChange, existing = [], canEdit }: PhotoFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const add = async (files: FileList | null) => {
    if (!files) return;
    const room = MAX_PHOTOS - value.length;
    if (files.length > room) toast.error(`Up to ${MAX_PHOTOS} photos allowed.`);
    setBusy(true);
    const added: UploadedStageFileDTO[] = [];
    for (const file of Array.from(files).slice(0, Math.max(room, 0))) {
      const uploaded = await uploadFile(elementId, file, "photo");
      if (uploaded) added.push(uploaded);
    }
    setBusy(false);
    if (added.length) onChange([...value, ...added]);
    if (inputRef.current) inputRef.current.value = "";
  };

  return (
    <div className="min-w-0">
      <span className={labelCls}>{label}</span>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        {existing.map((p) => (
          <a key={p.id} href={p.url} target="_blank" rel="noopener noreferrer">
            <img src={p.url} alt={p.name} className="h-14 w-14 rounded-lg object-cover border border-brand-border" />
          </a>
        ))}
        {value.map((f) => (
          <span key={f.s3Key} className="inline-flex max-w-full items-center gap-1 rounded-lg bg-brand-soft px-2.5 py-1.5 text-xs text-brand-primary">
            <span className="truncate max-w-[10rem]">{f.name}</span>
            {canEdit && (
              <button type="button" aria-label={`Remove ${f.name}`} onClick={() => onChange(value.filter((x) => x !== f))} className="cursor-pointer">
                <X className="h-3 w-3" />
              </button>
            )}
          </span>
        ))}
        {!existing.length && !value.length && !canEdit && <span className="text-sm text-brand-muted">None</span>}
        {canEdit && value.length < MAX_PHOTOS && (
          <>
            <input ref={inputRef} type="file" accept="image/*" multiple hidden onChange={(e) => void add(e.target.files)} />
            <button
              type="button"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-dashed border-brand-border px-3 text-sm font-medium text-brand-primary hover:bg-brand-soft cursor-pointer disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Upload
            </button>
          </>
        )}
      </div>
    </div>
  );
}

interface PdfFieldProps {
  label: string;
  elementId: string;
  value: UploadedStageFileDTO | null;
  onChange: (file: UploadedStageFileDTO | null) => void;
  existing?: { id: string; name: string } | null;
  canEdit: boolean;
}

export function PdfField({ label, elementId, value, onChange, existing, canEdit }: PdfFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    const uploaded = await uploadFile(elementId, file, "pdf");
    setBusy(false);
    if (uploaded) onChange(uploaded);
    if (inputRef.current) inputRef.current.value = "";
  };

  const openExisting = async () => {
    if (!existing) return;
    try {
      window.open(await apiClient.getDocumentDownloadUrl(existing.id), "_blank", "noopener,noreferrer");
    } catch {
      toast.error("Unable to open document right now.");
    }
  };

  return (
    <div className="min-w-0">
      <span className={labelCls}>{label}</span>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        {existing && !value && (
          <button type="button" onClick={() => void openExisting()} className="inline-flex min-h-11 items-center gap-1.5 text-sm text-brand-primary underline cursor-pointer">
            <FileText className="h-4 w-4" /> <span className="truncate max-w-[14rem]">{existing.name}</span>
          </button>
        )}
        {value && (
          <span className="inline-flex max-w-full items-center gap-1.5 rounded-lg bg-brand-soft px-2.5 py-1.5 text-xs text-brand-primary">
            <FileText className="h-3.5 w-3.5 shrink-0" /> <span className="truncate max-w-[14rem]">{value.name}</span>
            {canEdit && (
              <button type="button" aria-label="Remove PDF" onClick={() => onChange(null)} className="cursor-pointer">
                <Trash2 className="h-3 w-3" />
              </button>
            )}
          </span>
        )}
        {!existing && !value && !canEdit && <span className="text-sm text-brand-muted">None</span>}
        {canEdit && (
          <>
            <input ref={inputRef} type="file" accept="application/pdf" hidden onChange={(e) => void pick(e.target.files?.[0])} />
            <button
              type="button"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-dashed border-brand-border px-3 text-sm font-medium text-brand-primary hover:bg-brand-soft cursor-pointer disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} {value || existing ? "Replace" : "Upload"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export function StageFooter(props: {
  saving: boolean;
  canEdit: boolean;
  canDelete: boolean;
  hasRecord: boolean;
  hasExistingFiles: boolean;
  onDelete: () => void;
}) {
  if (!props.canEdit) return null;
  return (
    <div className="space-y-3">
      {props.hasExistingFiles && (
        <p className="text-xs text-amber-700">Saving replaces the attached photos and PDF. Upload them again to keep them.</p>
      )}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {props.hasRecord && props.canDelete && (
          <button type="button" disabled={props.saving} onClick={props.onDelete} className="min-h-11 rounded-xl border border-red-200 px-5 text-sm font-semibold text-red-600 hover:bg-red-50 cursor-pointer disabled:opacity-60">
            Delete record
          </button>
        )}
        <button type="submit" disabled={props.saving} className="min-h-11 rounded-xl bg-brand-primary px-6 text-sm font-semibold text-white hover:opacity-90 cursor-pointer disabled:opacity-60">
          {props.saving ? "Saving..." : "Save"}
        </button>
      </div>
    </div>
  );
}

export const todayISO = () => new Date().toLocaleDateString("en-CA");

export function useStageActions(elementId: string, stage: StageType, onSaved: (status: ElementStatus) => void) {
  const [saving, setSaving] = useState(false);
  const run = async (fn: () => Promise<{ status: ElementStatus }>, ok: string) => {
    setSaving(true);
    try {
      const { status } = await fn();
      toast.success(ok);
      onSaved(status);
    } catch (err) {
      toast.error(errorMessage(err, "Request failed"));
    } finally {
      setSaving(false);
    }
  };
  return {
    saving,
    save: (body: SaveInspectionRequestDTO | SaveReceivingRequestDTO | SaveInstallationRequestDTO) =>
      run(() => apiClient.saveStage(elementId, stage, body), "Record saved"),
    remove: () => {
      if (window.confirm("Delete this record? Its photos and PDF are removed too.")) {
        void run(() => apiClient.deleteStage(elementId, stage), "Record deleted");
      }
    },
  };
}
