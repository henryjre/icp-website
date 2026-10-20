import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function formatAmountFromCents(amountCents: number): string {
  return (amountCents / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export interface InvoicePdfData {
  year: number;
  month: number;
  amountCents: number;
  status: string;
  paidAt: Date | null;
}

export async function renderInvoicePdf(invoice: InvoicePdfData): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]); // A4
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const boldFont = await doc.embedFont(StandardFonts.HelveticaBold);

  const { height } = page.getSize();
  const marginX = 50;
  let cursorY = height - 80;

  const monthName = MONTH_NAMES[invoice.month - 1] ?? String(invoice.month);

  page.drawText("Invoice", {
    x: marginX,
    y: cursorY,
    size: 24,
    font: boldFont,
    color: rgb(0.1, 0.1, 0.1),
  });

  cursorY -= 50;

  const lines: Array<[string, string]> = [
    ["Billing period", `${monthName} ${invoice.year}`],
    ["Amount", `PHP ${formatAmountFromCents(invoice.amountCents)}`],
    ["Status", invoice.status],
  ];

  if (invoice.paidAt) {
    lines.push(["Paid on", invoice.paidAt.toISOString().slice(0, 10)]);
  }

  for (const [label, value] of lines) {
    page.drawText(`${label}:`, {
      x: marginX,
      y: cursorY,
      size: 12,
      font: boldFont,
      color: rgb(0.2, 0.2, 0.2),
    });
    page.drawText(value, {
      x: marginX + 150,
      y: cursorY,
      size: 12,
      font,
      color: rgb(0.1, 0.1, 0.1),
    });
    cursorY -= 24;
  }

  return doc.save();
}
