import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { PDFDocument, type PDFImage, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { invoiceIssueDate, periodLabel } from "./period.js";
import type { LineItem } from "./invoiceGeneration.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = join(__dirname, "../../assets/invoice");

// Brand palette, taken directly from Omnilert Technology Solutions' logo
// assets (Assets/logo.svg: fill #2563eb and #1e3a8a) — not invented here.
const BRAND_BLUE = rgb(0x25 / 255, 0x63 / 255, 0xeb / 255);
const BRAND_NAVY = rgb(0x1e / 255, 0x3a / 255, 0x8a / 255);
const INK = rgb(0.13, 0.15, 0.19);
const MUTED = rgb(0.45, 0.47, 0.52);
const RULE = rgb(0.88, 0.89, 0.92);
const PANEL = rgb(0.957, 0.965, 0.988); // faint navy tint behind the summary band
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

// For invoices stored without line items. Same wording as the subscription_default_line_item migration.
const MAINTENANCE_LABEL = "Annual Website Maintenance and Hosting";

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
  partyLabels: [string, string] = ["FROM", "BILL TO"],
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

  page.drawText(partyLabels[0], { x: MARGIN_X, y: cursorY, size: 9.5, font: fonts.semiBold, color: BRAND_BLUE });
  page.drawText(partyLabels[1], { x: billToX, y: cursorY, size: 9.5, font: fonts.semiBold, color: BRAND_BLUE });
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
  /** null for invoices from before line items: drawn as one maintenance-fee row. */
  items?: LineItem[] | null;
  status: string;
  paidAt: Date | null;
  /** Confirmed payments, oldest first; each is listed under the total with the balance left after them. */
  payments?: PdfPayment[];
}

export interface PdfPayment {
  amountCents: number;
  receivedAt: Date;
  receiptNumber: string;
}

export interface PdfPaymentMethod {
  label: string;
  details: string;
}

function drawStatusBadge(page: PDFPage, fonts: Fonts, isPaid: boolean, x: number, baselineY: number, label = isPaid ? "PAID" : "UNPAID") {
  const paddingX = 9;
  const height = 18;
  const width = fonts.bold.widthOfTextAtSize(label, 8.5) + paddingX * 2;
  const y = baselineY - 5; // sits on the same baseline as the neighbouring values
  page.drawRectangle({ x, y, width, height, color: isPaid ? PAID_BG : UNPAID_BG });
  page.drawText(label, { x: x + paddingX, y: y + 5.5, size: 8.5, font: fonts.bold, color: isPaid ? PAID_FG : UNPAID_FG });
}

/** "How to pay": each payment method as written on the admin page, then what to do after paying. */
function drawPaymentMethods(page: PDFPage, fonts: Fonts, methods: PdfPaymentMethod[], startY: number, contentRight: number) {
  if (methods.length === 0) return;
  let cursorY = startY;
  page.drawText("How to pay", { x: MARGIN_X, y: cursorY, size: 11.5, font: fonts.semiBold, color: BRAND_NAVY });
  cursorY -= 22;

  const gap = 24;
  const colWidth = (contentRight - MARGIN_X - gap) / 2;
  const lineHeight = 13;
  const footerTop = 110;
  for (let i = 0; i < methods.length; i += 2) {
    const row = methods.slice(i, i + 2);
    const heights = row.map((m) => 16 + m.details.split("\n").reduce((n, line) => n + lineCount(line, fonts.regular, 9.5, colWidth), 0) * lineHeight);
    const rowHeight = Math.max(...heights);
    // shortcut: methods that don't fit above the footer are left off; fine for a handful, paginate if the list grows.
    if (cursorY - rowHeight < footerTop + 40) break;
    row.forEach((method, col) => {
      const x = MARGIN_X + col * (colWidth + gap);
      page.drawText(method.label, { x, y: cursorY, size: 10, font: fonts.semiBold, color: INK });
      let y = cursorY - 16;
      for (const line of method.details.split("\n")) {
        drawWrapped(page, line, x, y, colWidth, fonts.regular, 9.5, MUTED, lineHeight);
        y -= lineCount(line, fonts.regular, 9.5, colWidth) * lineHeight;
      }
    });
    cursorY -= rowHeight + 16;
  }

  const note = "After paying, submit the reference number and a copy of your receipt on the ICP billing site so we can confirm your payment.";
  drawWrapped(page, note, MARGIN_X, cursorY - 4, contentRight - MARGIN_X, fonts.regular, 9.5, INK, lineHeight);
}

export async function renderInvoicePdf(invoice: InvoicePdfData, paymentMethods: PdfPaymentMethod[] = []): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const { fonts, logo } = await loadAssets(doc);
  const { regular, medium, semiBold, bold } = fonts;

  const page = doc.addPage(PAGE_SIZE);
  const contentRight = page.getSize().width - MARGIN_X;

  let cursorY = drawDocumentHeader(page, fonts, logo, "INVOICE", invoiceNumber(invoice.year, invoice.month));

  // --- Summary band: when, for what period, and its status (the amount is in the table and total below) ---
  const isPaid = invoice.status === "Paid";
  const payments = invoice.payments ?? [];
  const paidCents = payments.reduce((sum, p) => sum + p.amountCents, 0);
  const bandHeight = 62;
  const bandTop = cursorY - 6;
  page.drawRectangle({ x: MARGIN_X, y: bandTop - bandHeight, width: contentRight - MARGIN_X, height: bandHeight, color: PANEL });

  const padX = 16;
  const valueY = bandTop - 41;
  const col = (contentRight - MARGIN_X - padX * 2) / 3;
  const colX = (i: number) => MARGIN_X + padX + col * i;
  drawLabelValue(page, "Issue date", formatDate(invoiceIssueDate(invoice.year)), colX(0), valueY, regular, semiBold);
  drawLabelValue(page, "Billing period", periodLabel(invoice.year, invoice.month, true), colX(1), valueY, regular, semiBold);
  page.drawText("Status", { x: colX(2), y: valueY + 14, size: 9, font: regular, color: MUTED });
  drawStatusBadge(page, fonts, isPaid, colX(2), valueY, isPaid ? "PAID" : paidCents > 0 ? "PARTLY PAID" : "UNPAID");

  cursorY = bandTop - bandHeight - 30;

  // --- Line item table ---
  cursorY = drawTableHeader(page, fonts, cursorY, contentRight);

  const rows = invoice.items ?? [{ label: MAINTENANCE_LABEL, amountCents: invoice.amountCents }];
  const descriptionWidth = contentRight - MARGIN_X - 130;
  const descLineHeight = 15;
  for (const row of rows) {
    const descLines = lineCount(row.label, regular, 10.5, descriptionWidth);
    drawWrapped(page, row.label, MARGIN_X, cursorY, descriptionWidth, regular, 10.5, INK, descLineHeight);
    drawRightAlignedText(page, `PHP ${formatAmountFromCents(row.amountCents)}`, contentRight, cursorY, medium, 10.5, INK);
    cursorY -= descLines * descLineHeight + 14;
  }

  cursorY = drawTotalDue(page, fonts, cursorY, contentRight, invoice.amountCents, isPaid ? "Total" : "Total due");

  if (payments.length > 0) {
    // Each confirmed payment, then what's left.
    for (const payment of payments) {
      const label = `Received ${formatDate(payment.receivedAt)} (${payment.receiptNumber})`;
      drawRightAlignedText(page, label, contentRight - 150, cursorY, semiBold, 10, PAID_FG);
      drawRightAlignedText(page, `- PHP ${formatAmountFromCents(payment.amountCents)}`, contentRight, cursorY, medium, 10.5, PAID_FG);
      cursorY -= 20;
    }
    cursorY -= 2;
    const balanceCents = Math.max(0, invoice.amountCents - paidCents);
    drawRightAlignedText(page, "Balance due", contentRight - 150, cursorY, semiBold, 11, INK);
    drawRightAlignedText(page, `PHP ${formatAmountFromCents(balanceCents)}`, contentRight, cursorY, bold, 12, INK);
    if (!isPaid) drawPaymentMethods(page, fonts, paymentMethods, cursorY - 36, contentRight);
  } else if (isPaid) {
    // Paid before payments were recorded one by one.
    const paidLabel = invoice.paidAt ? `Paid on ${formatDate(invoice.paidAt)}` : "Paid";
    drawRightAlignedText(page, paidLabel, contentRight - 150, cursorY, semiBold, 10, PAID_FG);
    drawRightAlignedText(page, `- PHP ${formatAmountFromCents(invoice.amountCents)}`, contentRight, cursorY, medium, 10.5, PAID_FG);
    cursorY -= 22;
    drawRightAlignedText(page, "Balance due", contentRight - 150, cursorY, semiBold, 11, INK);
    drawRightAlignedText(page, "PHP 0.00", contentRight, cursorY, bold, 12, INK);
  } else {
    drawPaymentMethods(page, fonts, paymentMethods, cursorY - 30, contentRight);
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
 * own line item — one row per unpaid year, same brand shell as the
 * single-invoice PDF, summed into one Total Due. There is no per-document
 * Paid/Unpaid badge here (unlike renderInvoicePdf) since the statement is
 * inherently a set of unpaid items; a single status would be redundant.
 */
export async function renderStatementPdf(invoices: StatementInvoiceLine[], paymentMethods: PdfPaymentMethod[] = []): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const { fonts, logo } = await loadAssets(doc);
  const { regular, medium, semiBold, bold } = fonts;

  const page = doc.addPage(PAGE_SIZE);
  const contentRight = page.getSize().width - MARGIN_X;

  const sorted = [...invoices].sort((a, b) => a.year - b.year || a.month - b.month);
  const earliest = sorted[0];
  const reference = earliest ? `STMT-${earliest.year}-${String(earliest.month).padStart(2, "0")}` : "STMT";

  let cursorY = drawDocumentHeader(page, fonts, logo, "STATEMENT", reference);

  // --- Summary band, same as the invoice's ---
  const latest = sorted[sorted.length - 1];
  const coveringPeriod =
    earliest && latest
      ? `${periodLabel(earliest.year, earliest.month, true).split(" – ")[0]} – ${periodLabel(latest.year, latest.month, true).split(" – ")[1]}`
      : "None";
  const totalWidth = contentRight - MARGIN_X;
  const totalCents = sorted.reduce((sum, inv) => sum + inv.amountCents, 0);
  const bandHeight = 62;
  const bandTop = cursorY - 6;
  page.drawRectangle({ x: MARGIN_X, y: bandTop - bandHeight, width: totalWidth, height: bandHeight, color: PANEL });
  const padX = 16;
  const valueY = bandTop - 41;
  const col = (totalWidth - padX * 2) / 3;
  drawLabelValue(page, "Issue date", formatDate(new Date()), MARGIN_X + padX, valueY, regular, semiBold);
  drawLabelValue(page, "Covering period", coveringPeriod, MARGIN_X + padX + col, valueY, regular, semiBold);
  drawLabelValue(page, "Unpaid invoices", String(sorted.length), MARGIN_X + padX + col * 2, valueY, regular, semiBold);

  cursorY = bandTop - bandHeight - 30;

  // --- Grouped line item: the maintenance-fee description is shown once
  // above the table (it's identical for every row), then each row below
  // is just its billing period and amount. ---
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
    const label = periodLabel(invoice.year, invoice.month);
    page.drawText(label, { x: MARGIN_X, y: cursorY, size: 10.5, font: regular, color: INK });
    drawRightAlignedText(page, `PHP ${formatAmountFromCents(invoice.amountCents)}`, contentRight, cursorY, medium, 10.5, INK);
    cursorY -= rowLineHeight + 10;
  }

  cursorY -= 6;

  cursorY = drawTotalDue(page, fonts, cursorY, contentRight, totalCents);
  if (totalCents > 0) drawPaymentMethods(page, fonts, paymentMethods, cursorY - 30, contentRight);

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
function drawTotalDue(page: PDFPage, fonts: Fonts, startY: number, contentRight: number, totalCents: number, label = "Total due"): number {
  let cursorY = startY;
  page.drawLine({ start: { x: MARGIN_X, y: cursorY }, end: { x: contentRight, y: cursorY }, thickness: 1, color: RULE });
  cursorY -= 28;

  drawRightAlignedText(page, label, contentRight - 150, cursorY, fonts.semiBold, 11, INK);
  drawRightAlignedText(page, `PHP ${formatAmountFromCents(totalCents)}`, contentRight, cursorY, fonts.bold, 15, BRAND_BLUE);
  return cursorY - 26;
}

export interface PaymentReceiptPdfData {
  receiptNumber: string;
  receivedAt: Date;
  amountCents: number;
  referenceNumber: string | null;
  invoice: { year: number; month: number; amountCents: number };
  /** Everything confirmed toward the invoice so far, this payment included. */
  paidToDateCents: number;
}

/** One confirmed payment: what was received, for which invoice, and what's left on it. */
export async function renderPaymentReceiptPdf(receipt: PaymentReceiptPdfData): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const { fonts, logo } = await loadAssets(doc);
  const { regular, medium, semiBold, bold } = fonts;

  const page = doc.addPage(PAGE_SIZE);
  const contentRight = page.getSize().width - MARGIN_X;
  const invoiceRef = invoiceNumber(receipt.invoice.year, receipt.invoice.month);

  let cursorY = drawDocumentHeader(page, fonts, logo, "RECEIPT", receipt.receiptNumber, ["ISSUED BY", "RECEIVED FROM"]);

  const bandHeight = 62;
  const bandTop = cursorY - 6;
  const totalWidth = contentRight - MARGIN_X;
  page.drawRectangle({ x: MARGIN_X, y: bandTop - bandHeight, width: totalWidth, height: bandHeight, color: PANEL });
  const padX = 16;
  const valueY = bandTop - 41;
  const col = (totalWidth - padX * 2) / 3;
  drawLabelValue(page, "Date received", formatDate(receipt.receivedAt), MARGIN_X + padX, valueY, regular, semiBold);
  drawLabelValue(page, "For invoice", invoiceRef, MARGIN_X + padX + col, valueY, regular, semiBold);
  drawLabelValue(page, "Reference", receipt.referenceNumber ?? "Not given", MARGIN_X + padX + col * 2, valueY, regular, semiBold);

  cursorY = bandTop - bandHeight - 30;
  cursorY = drawTableHeader(page, fonts, cursorY, contentRight);

  const description = `Payment toward invoice ${invoiceRef}, ${periodLabel(receipt.invoice.year, receipt.invoice.month)}`;
  const descriptionWidth = contentRight - MARGIN_X - 130;
  drawWrapped(page, description, MARGIN_X, cursorY, descriptionWidth, regular, 10.5, INK, 15);
  drawRightAlignedText(page, `PHP ${formatAmountFromCents(receipt.amountCents)}`, contentRight, cursorY, medium, 10.5, INK);
  cursorY -= lineCount(description, regular, 10.5, descriptionWidth) * 15 + 14;

  cursorY = drawTotalDue(page, fonts, cursorY, contentRight, receipt.amountCents, "Amount received");

  const balanceCents = Math.max(0, receipt.invoice.amountCents - receipt.paidToDateCents);
  const summary: [string, string][] = [
    ["Invoice total", `PHP ${formatAmountFromCents(receipt.invoice.amountCents)}`],
    ["Paid to date", `PHP ${formatAmountFromCents(receipt.paidToDateCents)}`],
  ];
  for (const [label, value] of summary) {
    drawRightAlignedText(page, label, contentRight - 150, cursorY, regular, 10, MUTED);
    drawRightAlignedText(page, value, contentRight, cursorY, medium, 10.5, INK);
    cursorY -= 18;
  }
  cursorY -= 4;
  drawRightAlignedText(page, balanceCents === 0 ? "Invoice paid in full" : "Balance remaining", contentRight - 150, cursorY, semiBold, 11, balanceCents === 0 ? PAID_FG : INK);
  drawRightAlignedText(page, `PHP ${formatAmountFromCents(balanceCents)}`, contentRight, cursorY, bold, 12, balanceCents === 0 ? PAID_FG : INK);

  const note = "This receipt acknowledges a payment received by Omnilert Technology Solutions. It is not a BIR-registered official receipt.";
  drawWrapped(page, note, MARGIN_X, cursorY - 48, totalWidth, regular, 9.5, MUTED, 13);

  drawFooter(page, fonts);
  return doc.save();
}
