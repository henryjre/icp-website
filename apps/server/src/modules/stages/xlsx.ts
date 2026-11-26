import ExcelJS from "exceljs";
import type { SummarySheetDTO } from "@icp/shared";

// Every cell is a plain string value, so text starting with "=" is never a formula.
export async function toXlsxBuffer(sheet: SummarySheetDTO): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Summary");
  const put = (cells: string[], bold = false) => {
    const row = ws.addRow(cells);
    if (bold) row.font = { bold: true };
  };
  put([sheet.title], true);
  for (const [k, v] of sheet.header) put([k, v]);
  for (const s of sheet.sections) {
    ws.addRow([]);
    put([s.title], true);
    if (s.emptyText) {
      put([s.emptyText]);
      continue;
    }
    for (const [k, v] of s.fields) put([k, v]);
    put(s.columns, true);
    for (const r of s.rows) put(r);
  }
  ws.columns.forEach((c) => (c.width = 26));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
