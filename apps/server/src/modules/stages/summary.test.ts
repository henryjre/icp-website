import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { buildSummarySheet } from "./summary.js";
import { toXlsxBuffer } from "./xlsx.js";

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const now = new Date("2026-11-26T01:00:00.000Z");
const el = () =>
  ({ name: "Box A", serialNumber: "SN-1", batch: 3, location: "Yard", status: "Delivered", castingDate: d("2026-10-01"), project: { name: "P1" } }) as any;
const rec = (stage: string, extra: object) =>
  ({ stage, date: d("2026-11-10"), personName: "Ann", documentId: null, photos: [], inspection: [], receiving: [], install: [], ...extra }) as any;
const section = (records: any[], i: number) => buildSummarySheet(el(), records, now).sections[i];

test("empty element shows not recorded", () =>
  assert.deepEqual(buildSummarySheet(el(), [], now).sections.map((s) => s.emptyText), ["Not yet recorded", "Not yet recorded", "Not yet recorded"]));
test("legacy Delivered prints as Received", () =>
  assert.deepEqual(buildSummarySheet(el(), [], now).header.find(([k]) => k === "Status"), ["Status", "Received"]));
test("inspection row printed", () =>
  assert.deepEqual(
    section([rec("PRE_DELIVERY_INSPECTION", { inspection: [
      { batch: "3", passedQty: 10, failedQty: 2, observedDamage: "Chipped edge", repairDate: d("2026-11-20"), photos: [1, 2], sortOrder: 0 },
      { batch: "4", passedQty: 8, failedQty: 0, observedDamage: null, repairDate: null, photos: [], sortOrder: 1 },
    ] })], 0).rows,
    [["3", "10", "2", "Chipped edge", "2026-11-20", "2"], ["4", "8", "0", "", "", ""]],
  ));
test("columns carry kinds the web colors and totals by", () =>
  assert.deepEqual(buildSummarySheet(el(), [], now).sections.map((s) => s.columnKinds), [
    ["text", "passed", "failed", "long", "text", "text"],
    ["text", "passed", "damaged", "long"],
    ["text", "text", "text", "long"],
  ]));
test("receiving row printed", () =>
  assert.deepEqual(
    section([rec("DELIVERY_RECEIVING", { receiving: [{ batch: "3", passedQty: 11, damagedQty: 1, remarks: null, sortOrder: 0 }] })], 1).rows[0],
    ["3", "11", "1", ""],
  ));
test("installation row printed", () =>
  assert.deepEqual(
    section([rec("INSTALLATION", { install: [{ batch: "3", catchBasinNumber: "CB-12", isEndPart: true, direction: "East", legacyDirection: null, remarks: null, sortOrder: 0 }] })], 2).rows[0],
    ["CB-12 + E", "3", "East", ""],
  ));
test("formula text stays text", async () => {
  const text = '=HYPERLINK("x")';
  const sheet = section([rec("DELIVERY_RECEIVING", { receiving: [{ batch: "3", passedQty: 0, damagedQty: 1, remarks: text, sortOrder: 0 }] })], 1);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await toXlsxBuffer({ title: "t", header: [], sections: [sheet] })) as any);
  let found: ExcelJS.Cell | undefined;
  for (const ws of wb.worksheets) ws.eachRow((row) => row.eachCell((c) => { if (c.value === text) found = c; }));
  assert.equal(found?.type, ExcelJS.ValueType.String);
});

test("workbook has an overview and one sheet per stage, with real numbers and totals", async () => {
  const sheet = buildSummarySheet(el(), [rec("DELIVERY_RECEIVING", { receiving: [
    { batch: "3", passedQty: 11, damagedQty: 1, remarks: null, sortOrder: 0 },
    { batch: "4", passedQty: 5, damagedQty: 0, remarks: null, sortOrder: 1 },
  ] })], now);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await toXlsxBuffer(sheet)) as any);
  assert.deepEqual(wb.worksheets.map((w) => w.name), ["Element Details", "Pre-Delivery Inspection", "Delivery Receiving", "Installation"]);
  const ws = wb.getWorksheet("Delivery Receiving")!;
  const cells: ExcelJS.Cell[] = [];
  ws.eachRow((row) => row.eachCell((c) => cells.push(c)));
  const batch = cells.find((c) => c.value === "3")!;
  assert.equal(batch.type, ExcelJS.ValueType.String); // batch ids keep their text
  assert.equal(ws.getRow(Number(batch.row)).getCell(2).value, 11);
  const total = cells.find((c) => c.value === "Total")!;
  assert.deepEqual(ws.getRow(Number(total.row)).getCell(2).value, { formula: `SUM(B${batch.row}:B${Number(batch.row) + 1})`, result: 16 });
});

test("installation has only its date field", () =>
  assert.deepEqual(section([rec("INSTALLATION", {})], 2).fields.map(([k]) => k), ["Installation Date"]));
test("inspection fields", () =>
  assert.deepEqual(section([rec("PRE_DELIVERY_INSPECTION", { documentId: "x", photos: [1, 2] })], 0).fields,
    [["Inspection Date", "2026-11-10"], ["Inspected by", "Ann"], ["Post-fabrication photos", "2"], ["RIN / Inspection Sheet", "Attached"]]));
test("exported is Manila date", () =>
  assert.deepEqual(buildSummarySheet(el(), [], new Date("2026-11-25T20:00:00Z")).header.at(-1), ["Exported", "2026-11-26"]));

test("overview carries a QR code only when given a link", async () => {
  const images = async (url?: string) => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await toXlsxBuffer(buildSummarySheet(el(), [], now), url)) as any);
    return wb.getWorksheet("Element Details")!.getImages().length;
  };
  assert.equal((await images("https://example.com/e/abc")) - (await images()), 1);
});
