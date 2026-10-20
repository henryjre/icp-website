import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { PDFDocument, type PDFImage, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = join(__dirname, "../../assets/invoice");

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const MONTH_NAMES_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

// Brand palette, taken directly from Omnilert Technology Solutions' logo
// assets (Assets/logo.svg: fill #2563eb and #1e3a8a) — not invented here.
const BRAND_BLUE = rgb(0x25 / 255, 0x63 / 255, 0xeb / 255);
const BRAND_NAVY = rgb(0x1e / 255, 0x3a / 255, 0x8a / 255);
const INK = rgb(0.13, 0.15, 0.19);
const MUTED = rgb(0.45, 0.47, 0.52);
const RULE = rgb(0.88, 0.89, 0.92);
const PAID_BG = rgb(0.906, 0.961, 0.914);
const PAID_FG = rgb(0.137, 0.549, 0.267);
const UNPAID_BG = rgb(0.996, 0.949, 0.863);
const UNPAID_FG = rgb(0.72, 0.435, 0.047);

const ISSUER = {
  name: "Omnilert Technology Solutions",
  email: "omnilert.fbw@gmail.com",
  address: "G/F Robinsons Starmills, San Jose, City of San Fernando, Pampanga",
};

const CLIENT = {
  name: "ICP-FNET Engineering",
  address: "Andres Bijasa Rd. Brgy. Gaya-Gaya, San Jose del Monte, Bulacan, 3023",
};

const MAINTENANCE_LABEL = "Monthly Maintenance Fee for Website Development, Database Use and Server Management";

const PAGE_SIZE: [number, number] = [595.28, 841.89]; // A4
const MARGIN_X = 56;

function formatAmountFromCents(amountCents: number): string {
  return (amountCents / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function invoiceNumber(year: number, month: number): string {
  return `INV-${year}-${String(month).padStart(2, "0")}`;
}

function formatDate(date: Date): string {
  return date.toLocaleDateString("en-PH", { year: "numeric", month: "long", day: "numeric" });
}

function monthLabel(year: number, month: number): string {
  const name = MONTH_NAMES[month - 1] ?? String(month);
  return `${name} ${year}`;
}

function monthLabelShort(year: number, month: number): string {
  const name = MONTH_NAMES_SHORT[month - 1] ?? String(month);
  return `${name} ${year}`;
}

function drawRightAlignedText(
  page: PDFPage,
  text: string,
  rightX: number,
  y: number,
  font: PDFFont,
  size: number,
  color = INK,
) {
  const width = font.widthOfTextAtSize(text, size);
  page.drawText(text, { x: rightX - width, y, size, font, color });
}

function lineCount(text: string, font: PDFFont, size: number, maxWidth: number): number {
  return wrapText(text, font, size, maxWidth).length;
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [""];
}

function drawWrapped(
  page: PDFPage,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  font: PDFFont,
  size: number,
  color: ReturnType<typeof rgb>,
  lineHeight: number,
) {
  const lines = wrapText(text, font, size, maxWidth);
  lines.forEach((line, idx) => {
    page.drawText(line, { x, y: y - idx * lineHeight, size, font, color });
  });
}

function drawLabelValue(
  page: PDFPage,
  label: string,
  value: string,
  x: number,
  y: number,
  labelFont: PDFFont,
  valueFont: PDFFont,
) {
  page.drawText(label, { x, y: y + 14, size: 9, font: labelFont, color: MUTED });
  page.drawText(value, { x, y, size: 11, font: valueFont, color: INK });
}

interface Fonts {
  regular: PDFFont;
  medium: PDFFont;
  semiBold: PDFFont;
  bold: PDFFont;
}

async function loadAssets(doc: PDFDocument): Promise<{ fonts: Fonts; logo: PDFImage }> {
  doc.registerFontkit(fontkit);

  const [regularBytes, mediumBytes, semiBoldBytes, boldBytes, logoBytes] = await Promise.all([
    readFileSync(join(ASSETS_DIR, "Montserrat-Regular.ttf")),
    readFileSync(join(ASSETS_DIR, "Montserrat-Medium.ttf")),
    readFileSync(join(ASSETS_DIR, "Montserrat-SemiBold.ttf")),
    readFileSync(join(ASSETS_DIR, "Montserrat-Bold.ttf")),
    readFileSync(join(ASSETS_DIR, "logo.png")),
  ]);

  const fonts: Fonts = {
    regular: await doc.embedFont(regularBytes),
    medium: await doc.embedFont(mediumBytes),
    semiBold: await doc.embedFont(semiBoldBytes),
    bold: await doc.embedFont(boldBytes),
  };
  const logo = await doc.embedPng(logoBytes);

  return { fonts, logo };
}

/**
 * Draws the shared document header: logo lockup (left), document title +
 * reference number (right), and the From / Bill To two-column block.
 * Returns the Y cursor position just below that block, ready for the
 * document-specific meta row / table to continue from.
 */
function drawDocumentHeader(
  page: PDFPage,
  fonts: Fonts,
  logo: PDFImage,
  title: string,
  reference: string,
): number {
  const { height } = page.getSize();
  const contentRight = page.getSize().width - MARGIN_X;

  const logoDisplayWidth = 170;
  const logoScale = logoDisplayWidth / logo.width;
  const logoDisplayHeight = logo.height * logoScale;
  const headerTop = height - 56;

  page.drawImage(logo, {
    x: MARGIN_X,
    y: headerTop - logoDisplayHeight,
    width: logoDisplayWidth,
    height: logoDisplayHeight,
  });

  drawRightAlignedText(page, title, contentRight, headerTop - 18, fonts.bold, 26, BRAND_NAVY);
  drawRightAlignedText(page, reference, contentRight, headerTop - 38, fonts.medium, 11, BRAND_BLUE);

  let cursorY = headerTop - logoDisplayHeight - 44;

  const colGap = 24;
  const colWidth = (contentRight - MARGIN_X - colGap) / 2;
  const billToX = MARGIN_X + colWidth + colGap;

  page.drawText("FROM", { x: MARGIN_X, y: cursorY, size: 9.5, font: fonts.semiBold, color: BRAND_BLUE });
  page.drawText("BILL TO", { x: billToX, y: cursorY, size: 9.5, font: fonts.semiBold, color: BRAND_BLUE });
  cursorY -= 18;

  const fromLines = [ISSUER.name, ISSUER.address, ISSUER.email];
  const billLines = [CLIENT.name, CLIENT.address];

  const maxPartyLines = Math.max(fromLines.length, billLines.length);
  for (let i = 0; i < maxPartyLines; i += 1) {
    const isName = i === 0;
    const font = isName ? fonts.semiBold : fonts.regular;
    const size = isName ? 11.5 : 10;
    const color = isName ? INK : MUTED;

    if (fromLines[i]) {
      drawWrapped(page, fromLines[i], MARGIN_X, cursorY, colWidth, font, size, color, 13);
    }
    if (billLines[i]) {
      drawWrapped(page, billLines[i], billToX, cursorY, colWidth, font, size, color, 13);
    }
    cursorY -= isName ? 16 : lineCount(fromLines[i] ?? billLines[i] ?? "", font, size, colWidth) * 13 + 3;
  }

  return cursorY - 10;
}

function drawFooter(page: PDFPage, fonts: Fonts) {
  const contentRight = page.getSize().width - MARGIN_X;
  const footerY = 64;
  page.drawLine({
    start: { x: MARGIN_X, y: footerY + 20 },
    end: { x: contentRight, y: footerY + 20 },
    thickness: 1,
    color: RULE,
  });
  page.drawText("Thank you for your continued partnership.", {
    x: MARGIN_X,
    y: footerY,
    size: 9.5,
    font: fonts.regular,
    color: MUTED,
  });
  drawRightAlignedText(page, ISSUER.email, contentRight, footerY, fonts.regular, 9.5, MUTED);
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
  const { fonts, logo } = await loadAssets(doc);
  const { regular, medium, semiBold, bold } = fonts;

  const page = doc.addPage(PAGE_SIZE);
  const contentRight = page.getSize().width - MARGIN_X;

  let cursorY = drawDocumentHeader(page, fonts, logo, "INVOICE", invoiceNumber(invoice.year, invoice.month));

  // --- Meta row: billing period, issue date, status ---
  page.drawLine({ start: { x: MARGIN_X, y: cursorY }, end: { x: contentRight, y: cursorY }, thickness: 1, color: RULE });
  cursorY -= 24;

  const metaColWidth = (contentRight - MARGIN_X) / 3;

  drawLabelValue(page, "Billing period", monthLabel(invoice.year, invoice.month), MARGIN_X, cursorY, regular, semiBold);
  drawLabelValue(page, "Issue date", formatDate(new Date()), MARGIN_X + metaColWidth, cursorY, regular, semiBold);

  // Badge is centered on the same visual mid-line as the "Billing period" /
  // "Issue date" values beside it (those are size-11 text with baseline at
  // cursorY; a cap-height of roughly 0.7× the font size puts their visual
  // center ~4px above that baseline, so the badge is centered there too,
  // not hung from cursorY directly, which previously made it sit visibly
  // lower than the other two values).
  const isPaid = invoice.status === "Paid";
  const badgeLabel = isPaid ? "PAID" : "UNPAID";
  const badgePaddingX = 10;
  const badgeTextWidth = bold.widthOfTextAtSize(badgeLabel, 9);
  const badgeWidth = badgeTextWidth + badgePaddingX * 2;
  const badgeHeight = 18;
  const badgeX = contentRight - badgeWidth;
  const valueVisualCenter = cursorY + 4;
  const badgeY = valueVisualCenter - badgeHeight / 2;

  page.drawText("Status", { x: MARGIN_X + metaColWidth * 2, y: cursorY + 14, size: 9, font: regular, color: MUTED });
  page.drawRectangle({ x: badgeX, y: badgeY, width: badgeWidth, height: badgeHeight, color: isPaid ? PAID_BG : UNPAID_BG });
  page.drawText(badgeLabel, {
    x: badgeX + badgePaddingX,
    y: badgeY + (badgeHeight - 9) / 2 + 1,
    size: 9,
    font: bold,
    color: isPaid ? PAID_FG : UNPAID_FG,
  });

  cursorY -= 46;

  // --- Line item table (single row) ---
  cursorY = drawTableHeader(page, fonts, cursorY, contentRight);

  const descriptionWidth = contentRight - MARGIN_X - 130;
  const descLineHeight = 15;
  const descLines = lineCount(MAINTENANCE_LABEL, regular, 10.5, descriptionWidth);
  drawWrapped(page, MAINTENANCE_LABEL, MARGIN_X, cursorY, descriptionWidth, regular, 10.5, INK, descLineHeight);
  drawRightAlignedText(page, `PHP ${formatAmountFromCents(invoice.amountCents)}`, contentRight, cursorY, medium, 10.5, INK);
  cursorY -= descLines * descLineHeight + 14;

  cursorY = drawTotalDue(page, fonts, cursorY, contentRight, invoice.amountCents);

  if (invoice.paidAt) {
    drawRightAlignedText(page, `Paid on ${formatDate(invoice.paidAt)}`, contentRight, cursorY, regular, 9.5, PAID_FG);
  }

  drawFooter(page, fonts);

  return doc.save();
}

export interface StatementInvoiceLine {
  year: number;
  month: number;
  amountCents: number;
}

/**
 * A consolidated statement covering every currently-unpaid invoice as its
 * own line item — one row per unpaid month, same brand shell as the
 * single-invoice PDF, summed into one Total Due. There is no per-document
 * Paid/Unpaid badge here (unlike renderInvoicePdf) since the statement is
 * inherently a set of unpaid items; a single status would be redundant.
 */
export async function renderStatementPdf(invoices: StatementInvoiceLine[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const { fonts, logo } = await loadAssets(doc);
  const { regular, medium, semiBold, bold } = fonts;

  const page = doc.addPage(PAGE_SIZE);
  const contentRight = page.getSize().width - MARGIN_X;

  const sorted = [...invoices].sort((a, b) => a.year - b.year || a.month - b.month);
  const earliest = sorted[0];
  const reference = earliest ? `STMT-${earliest.year}-${String(earliest.month).padStart(2, "0")}` : "STMT";

  let cursorY = drawDocumentHeader(page, fonts, logo, "STATEMENT", reference);

  // --- Meta row: covering period, issue date ---
  page.drawLine({ start: { x: MARGIN_X, y: cursorY }, end: { x: contentRight, y: cursorY }, thickness: 1, color: RULE });
  cursorY -= 24;

  // Unequal columns: "Unpaid invoices" only ever needs a couple of
  // characters, so it gets a narrow fixed width and Covering period /
  // Issue date split the rest of the row evenly.
  const totalWidth = contentRight - MARGIN_X;
  const countColWidth = 110;
  const wideColWidth = (totalWidth - countColWidth) / 2;

  const coveringPeriod = earliest
    ? sorted.length === 1
      ? monthLabelShort(earliest.year, earliest.month)
      : `${monthLabelShort(earliest.year, earliest.month)} – ${monthLabelShort(sorted[sorted.length - 1].year, sorted[sorted.length - 1].month)}`
    : "—";

  drawLabelValue(page, "Covering period", coveringPeriod, MARGIN_X, cursorY, regular, semiBold);
  drawLabelValue(page, "Issue date", formatDate(new Date()), MARGIN_X + wideColWidth, cursorY, regular, semiBold);
  drawLabelValue(
    page,
    "Unpaid invoices",
    String(sorted.length),
    MARGIN_X + wideColWidth * 2,
    cursorY,
    regular,
    semiBold,
  );

  cursorY -= 46;

  // --- Grouped line item: the maintenance-fee description is shown once
  // above the table (it's identical for every row), then each row below
  // is just its billing month and amount. ---
  page.drawText("Line item", { x: MARGIN_X, y: cursorY, size: 9, font: regular, color: MUTED });
  cursorY -= 15;
  const descriptionWidth = totalWidth;
  const descLineHeight = 14;
  const descLines = lineCount(MAINTENANCE_LABEL, semiBold, 11, descriptionWidth);
  drawWrapped(page, MAINTENANCE_LABEL, MARGIN_X, cursorY, descriptionWidth, semiBold, 11, INK, descLineHeight);
  cursorY -= descLines * descLineHeight + 16;

  cursorY = drawTableHeader(page, fonts, cursorY, contentRight);

  const rowLineHeight = 14;

  for (const invoice of sorted) {
    const label = monthLabel(invoice.year, invoice.month);
    page.drawText(label, { x: MARGIN_X, y: cursorY, size: 10.5, font: regular, color: INK });
    drawRightAlignedText(page, `PHP ${formatAmountFromCents(invoice.amountCents)}`, contentRight, cursorY, medium, 10.5, INK);
    cursorY -= rowLineHeight + 10;
  }

  cursorY -= 6;

  const totalCents = sorted.reduce((sum, inv) => sum + inv.amountCents, 0);
  cursorY = drawTotalDue(page, fonts, cursorY, contentRight, totalCents);

  drawFooter(page, fonts);

  return doc.save();
}

/** Draws the "DESCRIPTION / AMOUNT" table header + rules; returns the cursor Y for the first row. */
function drawTableHeader(page: PDFPage, fonts: Fonts, startY: number, contentRight: number): number {
  let cursorY = startY;
  page.drawLine({ start: { x: MARGIN_X, y: cursorY }, end: { x: contentRight, y: cursorY }, thickness: 1.5, color: BRAND_NAVY });
  cursorY -= 20;

  page.drawText("DESCRIPTION", { x: MARGIN_X, y: cursorY, size: 9.5, font: fonts.semiBold, color: MUTED });
  drawRightAlignedText(page, "AMOUNT", contentRight, cursorY, fonts.semiBold, 9.5, MUTED);
  cursorY -= 18;

  page.drawLine({ start: { x: MARGIN_X, y: cursorY }, end: { x: contentRight, y: cursorY }, thickness: 1, color: RULE });
  return cursorY - 22;
}

/** Draws the closing rule + "Total due" line; returns the cursor Y below it. */
function drawTotalDue(page: PDFPage, fonts: Fonts, startY: number, contentRight: number, totalCents: number): number {
  let cursorY = startY;
  page.drawLine({ start: { x: MARGIN_X, y: cursorY }, end: { x: contentRight, y: cursorY }, thickness: 1, color: RULE });
  cursorY -= 28;

  drawRightAlignedText(page, "Total due", contentRight - 150, cursorY, fonts.semiBold, 11, INK);
  drawRightAlignedText(page, `PHP ${formatAmountFromCents(totalCents)}`, contentRight, cursorY, fonts.bold, 15, BRAND_BLUE);
  return cursorY - 26;
}
