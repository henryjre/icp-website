import type { Prisma, StagePhoto } from "@prisma/client";
import type { StagePhotoDTO, StageRecordDTO } from "@icp/shared";
import { createPresignedDownloadUrl } from "../../lib/s3.js";
import type {
  Activity,
  Document,
  Element,
  Project,
  ProgressUpdate,
  ProgressImage,
  User,
  ActivityType,
  DocumentCategory,
  DocumentScope,
} from "@prisma/client";
import { formatBytes, toDateLabelParts, toDateOnly } from "../../utils/date.js";

export type ActivityRecord = Activity & { actor: User };
export type DocumentRecord = Document & { uploadedBy: User };
export type ProgressUpdateRecord = ProgressUpdate & {
  author: User;
  images: ProgressImage[];
};
export type ElementRecord = Element & {
  createdBy: User;
  documents?: DocumentRecord[];
  progressUpdates?: ProgressUpdateRecord[];
  activities?: ActivityRecord[];
  project?: Project;
};
export type ProjectRecord = Project & {
  createdBy: User;
  elements?: ElementRecord[];
  documents?: DocumentRecord[];
  activities?: ActivityRecord[];
  _count?: {
    elements?: number;
  };
};

export type ProjectElementSummary = {
  total: number;
  casted: number;
  inspected: number;
  received: number;
  installed: number;
};

// A stored legacy "Delivered" counts as received.
export function summarizeStatuses(rows: { status: string; count: number }[]) {
  const sum = (...s: string[]) => rows.filter((r) => s.includes(r.status)).reduce((n, r) => n + r.count, 0);
  return {
    casted: sum("Casted"),
    inspected: sum("Inspected"),
    received: sum("Received", "Delivered"),
    installed: sum("Installed"),
  };
}

function summarizeElements(elements: { status: string }[]) {
  return summarizeStatuses(elements.map((e) => ({ status: e.status, count: 1 })));
}

function normalizeActivityType(type: ActivityType):
  | "created"
  | "updated"
  | "status"
  | "document"
  | "comment"
  | "delivered" {
  return type;
}

export function mapActivity(activity: ActivityRecord) {
  const { date, time } = toDateLabelParts(activity.occurredAt);
  return {
    id: activity.id,
    action: activity.action,
    user: activity.actor.email,
    role: activity.actor.role ?? "unassigned",
    date,
    time,
    description: activity.description,
    type: normalizeActivityType(activity.type),
  };
}

export function mapDocument(document: DocumentRecord) {
  return {
    id: document.id,
    name: document.name,
    mimeType: document.mimeType,
    category: document.category as DocumentCategory,
    scope: document.scope as DocumentScope,
    type: document.docType,
    size: formatBytes(document.sizeBytes),
    uploadedBy: document.uploadedBy.email,
    date: toDateOnly(document.createdAt),
    isConfidential: document.isConfidential,
  };
}

export function mapProgressUpdate(update: ProgressUpdateRecord) {
  const { date, time } = toDateLabelParts(update.createdAt);
  return {
    id: update.id,
    note: update.note,
    author: update.author.email,
    role: update.author.role ?? "unassigned",
    date,
    time,
    images: update.images.map((image) => ({
      id: image.id,
      name: image.name,
      mimeType: image.mimeType,
      size: formatBytes(image.sizeBytes),
    })),
  };
}

export function mapElementListItem(element: ElementRecord, projectName: string) {
  return {
    id: element.id,
    projectId: element.projectId,
    projectName,
    batch: element.batch,
    serialNumber: element.serialNumber,
    name: element.name,
    location: element.location,
    status: element.status === "Delivered" ? "Received" : element.status,
    castingDate: toDateOnly(element.castingDate),
    createdBy: element.createdBy.email,
    createdDate: toDateOnly(element.createdAt),
    lastUpdated: toDateOnly(element.updatedAt),
    shortToken: element.shortToken,
  };
}

export function mapElementDetail(element: ElementRecord, projectName: string) {
  const docs = (element.documents ?? []).filter((d) => d.scope === "ELEMENT");
  const activities = element.activities ?? [];
  const progressUpdates = element.progressUpdates ?? [];
  const testResults = docs.filter((d) => d.category === "TEST_RESULT" as DocumentCategory).map(mapDocument);
  const planDocuments = docs.filter((d) => d.category === "PLAN" as DocumentCategory).map(mapDocument);

  return {
    ...mapElementListItem(element, projectName),
    testResults,
    planDocuments,
    progressUpdates: progressUpdates.map(mapProgressUpdate),
    activityHistory: activities.map(mapActivity),
  };
}

export function mapProjectListItem(project: ProjectRecord) {
  const elements = project.elements ?? [];
  const total = project._count?.elements ?? elements.length;
  return {
    id: project.id,
    projectCode: project.projectCode,
    name: project.name,
    location: project.location,
    dateStarted: toDateOnly(project.dateStarted),
    status: project.status,
    completionDate: project.completionDate ? toDateOnly(project.completionDate) : null,
    thumbnail: project.thumbnail,
    client: project.clientName,
    elementSummary: {
      total,
      ...summarizeElements(elements),
    },
    elements: elements.map((element) => mapElementListItem(element, project.name)),
  };
}

export function mapProjectDetail(project: ProjectRecord, elementSummary?: ProjectElementSummary) {
  const elements = project.elements ?? [];
  const docs = (project.documents ?? []).filter((doc) => doc.scope === "PROJECT");
  const activities = project.activities ?? [];
  const summary = elementSummary ?? {
    total: elements.length,
    ...summarizeElements(elements),
  };

  return {
    id: project.id,
    projectCode: project.projectCode,
    name: project.name,
    location: project.location,
    dateStarted: toDateOnly(project.dateStarted),
    status: project.status,
    completionDate: project.completionDate ? toDateOnly(project.completionDate) : null,
    thumbnail: project.thumbnail,
    client: project.clientName,
    elementSummary: summary,
    projectDocuments: docs.map(mapDocument),
    activityHistory: activities.map(mapActivity),
  };
}

type StageRecordFull = Prisma.StageRecordGetPayload<{
  include: {
    updatedBy: true;
    document: { include: { uploadedBy: true } };
    inspection: { include: { photos: true } };
    receiving: true;
    install: true;
    photos: true;
  };
}>;

export async function mapStageRecord(record: StageRecordFull): Promise<StageRecordDTO> {
  const photo = async (p: StagePhoto): Promise<StagePhotoDTO> => ({
    id: p.id,
    name: p.name,
    mimeType: p.mimeType,
    sizeBytes: p.sizeBytes,
    s3Key: p.s3Key,
    url: await createPresignedDownloadUrl(p.s3Key),
  });
  const bySort = <T extends { sortOrder: number }>(items: T[]) => [...items].sort((a, b) => a.sortOrder - b.sortOrder);
  const byCreated = (items: StagePhoto[]) => [...items].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  const rows =
    record.stage === "PRE_DELIVERY_INSPECTION"
      ? await Promise.all(
          bySort(record.inspection).map(async (row) => ({
            id: row.id,
            batch: row.batch,
            passedQty: row.passedQty,
            failedQty: row.failedQty,
            observedDamage: row.observedDamage,
            repairDate: row.repairDate ? toDateOnly(row.repairDate) : null,
            repairPhotos: await Promise.all(byCreated(row.photos).map(photo)),
          })),
        )
      : record.stage === "DELIVERY_RECEIVING"
        ? bySort(record.receiving).map((r) => ({
            id: r.id,
            batch: r.batch,
            passedQty: r.passedQty,
            damagedQty: r.damagedQty,
            remarks: r.remarks,
          }))
        : bySort(record.install).map((r) => ({
            id: r.id,
            batch: r.batch,
            catchBasinNumber: r.catchBasinNumber,
            direction: r.direction ?? "",
            isEndPart: r.isEndPart,
            remarks: r.remarks,
          }));

  return {
    stage: record.stage,
    date: toDateOnly(record.date),
    personName: record.personName,
    document: record.document ? mapDocument(record.document) : null,
    pdf: record.document
      ? { s3Key: record.document.s3Key, name: record.document.name, mimeType: record.document.mimeType, sizeBytes: record.document.sizeBytes }
      : null,
    photos: await Promise.all(byCreated(record.photos).map(photo)),
    rows,
    updatedBy: record.updatedBy.fullName,
    updatedAt: record.updatedAt.toISOString(),
  };
}
