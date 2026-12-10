import { readFileSync } from "node:fs";
import ExcelJS from "exceljs";
import QRCode from "qrcode";
import type { SummaryColumnKind, SummarySheetDTO } from "@icp/shared";

type Section = SummarySheetDTO["sections"][number];

const NAVY = "FF1A237E";
const SOFT = "FFE8EDFC";
const BAND = "FFF5F7FC";
const LINE = "FFC8D5E8";
const MUTED = "FF4E5F7A";
const GREEN = "FF15803D";
const RED = "FFB91C1C";
const AMBER = "FFB45309";
const COUNT: SummaryColumnKind[] = ["passed", "failed", "damaged"];
const TONE: Partial<Record<SummaryColumnKind, string>> = { passed: GREEN, failed: RED, damaged: AMBER };
const DATE_FMT = "mmmm dd, yyyy";
// Identifiers that look numeric but must keep their exact text (leading zeros, "1" vs "01").
const KEEP_TEXT = /^(Batch|Serial Number|Catch Basin Number)$/;

// Same path from src/ (dev) and dist/ (build): both sit three levels below apps/server.
const LOGO_URL = new URL("../../../assets/logo-icp.png", import.meta.url);
let logo: Buffer | null | undefined;
function logoPng() {
  if (logo === undefined) {
    try { logo = readFileSync(LOGO_URL); } catch { logo = null; } // a missing logo must not break the export
  }
  return logo;
}
const logoIds = new WeakMap<ExcelJS.Workbook, number>();
// Rows 1–3 letterhead, row 4 section band, row 5 spacer; content starts here.
const TOP = 6;

const fill = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const thin = { style: "thin" as const, color: { argb: LINE } };

// Only our own digits and ISO dates become numbers/dates; every other value stays a plain string,
// so user text starting with "=" is never a formula.
function cellValue(v: string, label = ""): ExcelJS.CellValue {
  if (!v) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const [y, m, d] = v.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  }
  if (!KEEP_TEXT.test(label) && /^(0|[1-9]\d{0,8})$/.test(v)) return Number(v);
  return v;
}

function put(cell: ExcelJS.Cell, v: string, label = "") {
  cell.value = cellValue(v, label);
  if (cell.value instanceof Date) cell.numFmt = DATE_FMT;
}

function newSheet(wb: ExcelJS.Workbook, name: string, cols: number, exported: string) {
  const ws = wb.addWorksheet(name, {
    views: [{ showGridLines: false }],
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 } },
    headerFooter: { oddFooter: `&L&8&K4E5F7AExported ${exported}&R&8&K4E5F7APage &P of &N` },
  });
  ws.columns = Array.from({ length: cols }, () => ({ width: 20 }));
  return ws;
}

// Letterhead: logo left, document title and element right; then a navy band naming this sheet.
function title(wb: ExcelJS.Workbook, ws: ExcelJS.Worksheet, cols: number, text: string, subtitle: string, exported: string) {
  const png = logoPng();
  // One embedded copy per workbook; every sheet points at it.
  if (png) ws.addImage((logoIds.get(wb) ?? logoIds.set(wb, wb.addImage({ buffer: png as any, extension: "png" })).get(wb))!, { tl: { col: 0.15, row: 0.25 }, ext: { width: 210, height: 74 }, editAs: "absolute" });
  const from = Math.ceil(cols / 2);
  const lines: [string, Partial<ExcelJS.Font>][] = [
    ["ELEMENT SUMMARY SHEET", { bold: true, size: 14, color: { argb: NAVY } }],
    [subtitle, { size: 10, color: { argb: MUTED } }],
    [`Exported ${exported}`, { size: 10, color: { argb: MUTED } }],
  ];
  lines.forEach(([v, font], i) => {
    ws.mergeCells(i + 1, from, i + 1, cols);
    const c = ws.getCell(i + 1, from);
    c.value = v;
    c.font = font;
    c.alignment = { vertical: "middle", horizontal: "right" };
    ws.getRow(i + 1).height = i === 0 ? 34 : 22;
  });
  ws.mergeCells(4, 1, 4, cols);
  const t = ws.getCell(4, 1);
  t.value = text.toUpperCase();
  t.font = { bold: true, size: 12, color: { argb: "FFFFFFFF" } };
  t.fill = fill(NAVY);
  t.alignment = { vertical: "middle", indent: 1 };
  ws.getRow(4).height = 26;
}

// A label/value card: small grey caps over a bold value, on a soft fill, spanning `span` columns.
function card(ws: ExcelJS.Worksheet, row: number, col: number, span: number, label: string, value: string) {
  ws.mergeCells(row, col, row, col + span - 1);
  ws.mergeCells(row + 1, col, row + 1, col + span - 1);
  const l = ws.getCell(row, col);
  l.value = label.toUpperCase();
  l.font = { size: 9, bold: true, color: { argb: MUTED } };
  const v = ws.getCell(row + 1, col);
  if (value) put(v, value); // overview Batch is a whole number, so no "number stored as text" flag
  else v.value = "—";
  v.font = { size: 11, bold: true, color: { argb: value ? NAVY : MUTED } };
  for (const c of [l, v]) {
    c.fill = fill(SOFT);
    c.alignment = { vertical: "middle", horizontal: "left", indent: 1, wrapText: true };
  }
  ws.getRow(row).height = 20;
  ws.getRow(row + 1).height = 24;
}

function sectionResult(s: Section) {
  if (s.emptyText) return s.emptyText;
  const counts = s.columnKinds.flatMap((k, j) =>
    COUNT.includes(k) ? [`${s.rows.reduce((n, r) => n + (Number(r[j]) || 0), 0)} ${s.columns[j].toLowerCase()}`] : []);
  return counts.length ? counts.join(", ") : `${s.rows.length} ${s.rows.length === 1 ? "location" : "locations"}`;
}

function overview(wb: ExcelJS.Workbook, sheet: SummarySheetDTO, subtitle: string, exported: string, qr: Buffer | null) {
  const cols = 6;
  const ws = newSheet(wb, "Element Details", cols, exported);
  // Wide/narrow pairs: cards span a pair; signature lines sit under the wide column so they don't touch.
  ws.columns = Array.from({ length: cols }, (_, i) => ({ width: i % 2 ? 15 : 23 }));
  title(wb, ws, cols, "Element Details", subtitle, exported);
  const h = Object.fromEntries(sheet.header);

  // Status strip: just the status, large and centred.
  const installed = h["Status"] === "Installed";
  ws.mergeCells(TOP, 1, TOP, cols);
  const st = ws.getCell(TOP, 1);
  st.value = h["Status"] ?? "—";
  st.font = { size: 16, bold: true, color: { argb: installed ? GREEN : NAVY } };
  st.fill = fill(installed ? "FFDCFCE7" : SOFT);
  st.alignment = { vertical: "middle", horizontal: "center" };
  ws.getRow(TOP).height = 36;

  // Three cards per row, each two columns wide, with a spacer row between rows of cards.
  // Exported lives in the subtitle and page footer, so the cards stay a clean 3×2 grid.
  const facts = sheet.header.filter(([k]) => k !== "Status" && k !== "Exported");
  // With a QR code, cards go two per row on the left and the code takes the right-hand pair of columns.
  const perRow = qr ? 2 : 3;
  facts.forEach(([k, v], i) => card(ws, TOP + 2 + Math.floor(i / perRow) * 3, 1 + (i % perRow) * 2, 2, k, v));
  const cardRows = Math.ceil(facts.length / perRow) * 3 - 1;
  if (qr) {
    const top = TOP + 2;
    ws.mergeCells(top, 5, top + cardRows - 1, 6);
    const box = ws.getCell(top, 5);
    box.value = "Scan to open this element";
    box.font = { size: 9, color: { argb: MUTED } };
    box.fill = fill(SOFT);
    box.alignment = { vertical: "bottom", horizontal: "center" };
    // exceljs drops fractional anchors, so offset in EMUs (9525 per px). Columns E–F render ~280–305px wide
    // (Windows vs Mac Calibri); 72px in centres the 150px code, and 22px down centres it above the caption.
    const px = 9525;
    ws.addImage(wb.addImage({ buffer: qr as any, extension: "png" }), {
      tl: { nativeCol: 4, nativeColOff: 72 * px, nativeRow: top - 1, nativeRowOff: 22 * px } as any,
      ext: { width: 150, height: 150 },
      editAs: "oneCell",
    });
  }
  let r = TOP + 2 + cardRows + 2;

  const head = ws.getCell(r, 1);
  head.value = "Stage progress";
  head.font = { bold: true, size: 12, color: { argb: NAVY } };
  r += 1;
  const cols4 = ["Stage", "Date", "By", "Result"];
  const spans = [2, 1, 1, 2];
  const starts = [1, 3, 4, 5];
  cols4.forEach((c, i) => {
    if (spans[i] > 1) ws.mergeCells(r, starts[i], r, starts[i] + spans[i] - 1);
    const cell = ws.getCell(r, starts[i]);
    cell.value = c;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = fill(NAVY);
    cell.alignment = { vertical: "middle", indent: 1 };
  });
  ws.getRow(r).height = 22;
  for (const s of sheet.sections) {
    r += 1;
    const f = Object.fromEntries(s.fields);
    const by = f["Inspected by"] ?? f["Received by"] ?? "";
    const vals = [s.title, s.fields[0]?.[1] ?? "", by, sectionResult(s)];
    vals.forEach((v, i) => {
      if (spans[i] > 1) ws.mergeCells(r, starts[i], r, starts[i] + spans[i] - 1);
      const cell = ws.getCell(r, starts[i]);
      if (i === 0) {
        cell.value = { text: v, hyperlink: `#'${s.title}'!A1` };
        cell.font = { color: { argb: NAVY }, underline: true, bold: true };
      } else {
        put(cell, v);
        if (!v) cell.value = "—";
        cell.font = { color: { argb: s.emptyText && i === 3 ? MUTED : NAVY }, italic: !!s.emptyText && i === 3 };
      }
      cell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
      cell.border = { bottom: thin };
    });
    ws.getRow(r).height = 22;
  }

  // Sign-off: three blocks, each two columns wide, with a signature line and a date line.
  r += 3;
  const sign = ws.getCell(r, 1);
  sign.value = "Sign-off";
  sign.font = { bold: true, size: 12, color: { argb: NAVY } };
  r += 1;
  ["Prepared by", "Checked by", "Approved by"].forEach((role, i) => {
    const c = 1 + i * 2;
    const rows: [number, string, number][] = [[r, role.toUpperCase(), 20], [r + 1, "", 40], [r + 2, "Signature over printed name", 18], [r + 3, "Date", 28]];
    for (const [row, text, height] of rows) {
      if (row !== r + 1 && row !== r + 3) ws.mergeCells(row, c, row, c + 1);
      const cell = ws.getCell(row, c);
      cell.value = text;
      cell.font = row === r ? { size: 9, bold: true, color: { argb: MUTED } } : { size: 9, color: { argb: MUTED } };
      cell.alignment = { vertical: "bottom", indent: 1 };
      if (row === r + 1 || row === r + 3) ws.getCell(row, c).border = { bottom: { style: "thin", color: { argb: NAVY } } };
      ws.getRow(row).height = height;
    }
  });
}

function stage(wb: ExcelJS.Workbook, s: Section, subtitle: string, exported: string) {
  const cols = Math.max(s.columns.length, 4);
  const ws = newSheet(wb, s.title, cols, exported);
  title(wb, ws, cols, s.title, subtitle, exported);
  if (s.emptyText) {
    ws.mergeCells(TOP, 1, TOP, cols);
    const c = ws.getCell(TOP, 1);
    c.value = s.emptyText;
    c.font = { italic: true, color: { argb: MUTED } };
    c.alignment = { indent: 1 };
    return;
  }

  // Details: two cards per row, each half the sheet wide; a lone card spans the full width.
  const half = Math.floor(cols / 2);
  const solo = s.fields.length === 1;
  s.fields.forEach(([k, v], i) => card(ws, TOP + Math.floor(i / 2) * 3, 1 + (i % 2) * half, solo ? cols : i % 2 ? cols - half : half, k, v));
  let r = TOP + Math.ceil(s.fields.length / 2) * 3;

  const headRow = ws.getRow(r);
  s.columns.forEach((c, j) => {
    const cell = headRow.getCell(j + 1);
    cell.value = c;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = fill(NAVY);
    cell.alignment = { vertical: "middle", horizontal: COUNT.includes(s.columnKinds[j]) ? "center" : "left", indent: 1, wrapText: true };
  });
  headRow.height = 24;
  // Excel draws the freeze line across the whole sheet, so only freeze when the table can scroll away.
  if (s.rows.length > 15) ws.views = [{ state: "frozen", ySplit: r, showGridLines: false }];
  const first = r + 1;

  s.rows.forEach((row, i) => {
    const xr = ws.getRow(first + i);
    row.forEach((v, j) => {
      const cell = xr.getCell(j + 1);
      const kind = s.columnKinds[j];
      put(cell, v, s.columns[j]);
      if (!v) cell.value = "—"; // blank cells read as deliberate, not missing
      const tone = TONE[kind];
      cell.font = { color: { argb: !v ? MUTED : tone && v !== "0" ? tone : NAVY }, bold: !!tone && !!v && v !== "0" };
      cell.alignment = { vertical: "top", horizontal: COUNT.includes(kind) ? "center" : "left", indent: 1, wrapText: kind === "long" };
      cell.border = { bottom: thin };
      if (i % 2) cell.fill = fill(BAND);
    });
  });

  // Totals for count columns, as live SUMs so edits in Excel stay correct.
  if (s.rows.length && s.columnKinds.some((k) => COUNT.includes(k))) {
    const tr = ws.getRow(first + s.rows.length);
    const last = first + s.rows.length - 1;
    s.columns.forEach((_, j) => {
      const cell = tr.getCell(j + 1);
      const kind = s.columnKinds[j];
      if (j === 0) cell.value = "Total";
      else if (COUNT.includes(kind)) {
        const col = ws.getColumn(j + 1).letter;
        const result = s.rows.reduce((n, row) => n + (Number(row[j]) || 0), 0);
        cell.value = { formula: `SUM(${col}${first}:${col}${last})`, result };
      }
      cell.font = { bold: true, color: { argb: NAVY } };
      cell.alignment = { horizontal: COUNT.includes(kind) ? "center" : "left", indent: 1 };
      cell.border = { top: { style: "medium", color: { argb: NAVY } } };
    });
    tr.height = 22;
  }

  // Fit columns to their longest value; long text wraps at a readable width.
  s.columns.forEach((c, j) => {
    // ISO dates render as "September 30, 2026", so size them by that, not by the raw string.
    const longest = Math.max(c.length, ...s.rows.map((row) => (/^\d{4}-\d{2}-\d{2}$/.test(row[j] ?? "") ? 18 : row[j]?.length ?? 0)));
    ws.getColumn(j + 1).width = s.columnKinds[j] === "long" ? 40 : Math.min(Math.max(longest + 6, 16), 32);
  });
}

// qrUrl: the element's public short link; without one the overview simply has no QR code.
export async function toXlsxBuffer(sheet: SummarySheetDTO, qrUrl?: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const h = Object.fromEntries(sheet.header);
  const exported = cellValue(h["Exported"] ?? "") instanceof Date
    ? new Date(`${h["Exported"]}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "2-digit", year: "numeric", timeZone: "UTC" })
    : h["Exported"] ?? "";
  const subtitle = h["Project"] ?? "";
  const qr = qrUrl ? await QRCode.toBuffer(qrUrl, { type: "png", width: 300, margin: 1, errorCorrectionLevel: "M", color: { dark: "#1a237e", light: "#ffffff" } }) : null;
  overview(wb, sheet, subtitle, exported, qr);
  for (const s of sheet.sections) stage(wb, s, subtitle, exported);
  // One typeface everywhere; viewers without a default (Quick Look, Numbers) otherwise fall back to a serif.
  for (const ws of wb.worksheets) ws.eachRow((row) => row.eachCell((c) => { c.font = { name: "Calibri", size: 11, ...c.font }; }));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
