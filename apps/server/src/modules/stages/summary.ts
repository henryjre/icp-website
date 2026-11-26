import type { Element, Prisma } from "@prisma/client";
import { formatInstallationLocation, type SummarySheetDTO, type StageType } from "@icp/shared";
import { toDateOnly } from "../../utils/date.js";

export type StageRecordWithRows = Prisma.StageRecordGetPayload<{
  include: { inspection: true; receiving: true; install: true; photos: true };
}>;

const RESULT: Record<string, string> = { PASSED: "Passed", FAILED: "Failed", WITH_DAMAGE: "With Damage" };
const yesNo = (v: unknown) => (v ? "Yes" : "No");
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
    personLabel: string,
    photoLabel: string,
    attachedLabel: string,
    columns: string[],
    rows: (r: StageRecordWithRows) => string[][],
  ) => {
    const r = get(stage);
    return {
      title,
      fields: r
        ? ([
            ["Date", toDateOnly(r.date)],
            [personLabel, r.personName ?? ""],
            [photoLabel, String(r.photos.length)],
            [attachedLabel, yesNo(r.documentId)],
          ] as [string, string][])
        : [],
      columns,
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
      ["Exported", exportedAt.toISOString()],
    ],
    sections: [
      section("PRE_DELIVERY_INSPECTION", "Pre-Delivery Inspection", "Inspected By", "Post-Fabrication Photos", "RIN Attached",
        ["Batch", "Qty", "Result", "Observed Damage", "Repair Date"],
        (r) => bySort(r.inspection).map((x) => [x.batch, String(x.quantity), RESULT[x.result], x.observedDamage ?? "", x.repairDate ? toDateOnly(x.repairDate) : ""])),
      section("DELIVERY_RECEIVING", "Delivery Receiving", "Received By", "Delivery Photos", "Receipt Attached",
        ["Batch", "Qty", "Result", "Remarks"],
        (r) => bySort(r.receiving).map((x) => [x.batch, String(x.quantity), RESULT[x.result], x.remarks ?? ""])),
      section("INSTALLATION", "Installation", "Installed By", "Installation Photos", "Document Attached",
        ["Batch", "Location", "Direction", "Remarks"],
        (r) => bySort(r.install).map((x) => [x.batch, formatInstallationLocation(x.catchBasinNumber, x.isEndPart), x.direction, x.remarks ?? ""])),
    ],
  };
}
