import type { StagePhotoDTO, UploadedStageFileDTO } from "@icp/shared";
import { ApiClientError, apiClient } from "../../lib/api/client";
import { MAX_DOCUMENT_UPLOAD_SIZE_BYTES } from "../../lib/documents";
import { getUploadErrorMessage, uploadToPresignedUrl } from "../../lib/uploads";
import { toast } from "../Toast";

export const MAX_PHOTOS = 10;

export type StagePhotoValue = UploadedStageFileDTO & { url?: string };
export const toPhotoValue = (p: StagePhotoDTO): StagePhotoValue => ({ s3Key: p.s3Key, name: p.name, mimeType: p.mimeType, sizeBytes: p.sizeBytes, url: p.url });

export const todayISO = () => new Date().toLocaleDateString("en-CA");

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

// Uploads up to `room` files one by one; failed files are reported and skipped.
export async function uploadFiles(elementId: string, files: File[], kind: "photo" | "pdf", room: number) {
  if (files.length > room) toast.error(`Up to ${MAX_PHOTOS} photos allowed.`);
  const uploaded: StagePhotoValue[] = [];
  for (const file of files.slice(0, Math.max(room, 0))) {
    const result = await uploadFile(elementId, file, kind);
    // The server signs a URL only once the record is saved; preview the local file until then.
    // shortcut: object URLs are never revoked, a few KB of handles per upload until the tab closes.
    if (result) uploaded.push({ ...result, url: kind === "photo" ? URL.createObjectURL(file) : undefined });
  }
  return uploaded;
}
