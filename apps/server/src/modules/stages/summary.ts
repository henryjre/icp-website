import type { Element, Prisma } from "@prisma/client";
import { formatInstallationLocation, type SummaryColumnKind, type SummarySheetDTO, type StageType } from "@icp/shared";
import { toDateLabelParts, toDateOnly } from "../../utils/date.js";

export type StageRecordWithRows = Prisma.StageRecordGetPayload<{
  include: { inspection: { include: { photos: true } }; receiving: true; install: true; photos: true };
}>;

const DIRECTION: Record<string, string> = { N: "North", E: "East", S: "South", W: "West" };
const attached = (v: unknown) => (v ? "Attached" : "None");
const bySort = <T extends { sortOrder: number }>(rows: T[]) => [...rows].sort((a, b) => a.sortOrder - b.sortOrder);

export function buildSummarySheet(
  element: Element & { project: { name: string } },
  records: StageRecordWithRows[],
  exportedAt: Date,
): SummarySheetDTO {
  const get = (stage: StageType) => records.find((r) => r.stage === stage);
  const section = (
    stage: StageType,
    title: string,
    dateLabel: string,
    extraFields: ((r: StageRecordWithRows) => [string, string])[],
    columns: [string, SummaryColumnKind][],
    rows: (r: StageRecordWithRows) => string[][],
  ) => {
    const r = get(stage);
    return {
      title,
      fields: r
        ? ([
            [dateLabel, toDateOnly(r.date)],
            ...extraFields.map((f) => f(r)),
          ] as [string, string][])
        : [],
      columns: columns.map(([label]) => label),
      columnKinds: columns.map(([, kind]) => kind),
      rows: r ? rows(r) : [],
      emptyText: r ? null : "Not yet recorded",
    };
  };

  return {
    title: "Element Summary Sheet",
    header: [
      ["Project", element.project.name],
      ["Element", element.name],
      ["Serial Number", element.serialNumber ?? ""],
      ["Batch", element.batch == null ? "" : String(element.batch)],
      ["Location", element.location],
      ["Casting Date", toDateOnly(element.castingDate)],
      ["Status", element.status === "Delivered" ? "Received" : element.status],
      ["Exported", toDateLabelParts(exportedAt).date],
    ],
    sections: [
      section("PRE_DELIVERY_INSPECTION", "Pre-Delivery Inspection", "Inspection Date",
        [(r) => ["Inspected by", r.personName ?? ""], (r) => ["Post-fabrication photos", String(r.photos.length)], (r) => ["RIN / Inspection Sheet", attached(r.documentId)]],
        [["Batch", "text"], ["Passed", "passed"], ["Failed", "failed"], ["Observed Damage", "long"], ["Repair Date", "text"], ["Repair Photos", "text"]],
        (r) => bySort(r.inspection).map((x) => {
          const failed = x.failedQty > 0;
          return [x.batch, String(x.passedQty), String(x.failedQty), failed ? x.observedDamage ?? "" : "", failed && x.repairDate ? toDateOnly(x.repairDate) : "", failed ? String(x.photos.length) : ""];
        })),
      section("DELIVERY_RECEIVING", "Delivery Receiving", "Delivery Date",
        [(r) => ["Received by", r.personName ?? ""], (r) => ["Delivery photos", String(r.photos.length)], (r) => ["Delivery Receipt", attached(r.documentId)]],
        [["Batch", "text"], ["Passed", "passed"], ["With Damage", "damaged"], ["Remarks", "long"]],
        (r) => bySort(r.receiving).map((x) => [x.batch, String(x.passedQty), String(x.damagedQty), x.remarks ?? ""])),
      section("INSTALLATION", "Installation", "Installation Date", [],
        [["Catch Basin Number", "text"], ["Batch", "text"], ["Cardinal Direction", "text"], ["Remarks", "long"]],
        (r) => bySort(r.install).map((x) => [formatInstallationLocation(x.catchBasinNumber, x.isEndPart), x.batch, DIRECTION[x.direction], x.remarks ?? ""])),
    ],
  };
}
