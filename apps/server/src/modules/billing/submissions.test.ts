import test from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { signSuperadminToken } from "./superadminAuth.js";
import { createAccessToken } from "../../lib/jwt.js";

// Sentinel year so this never touches real billing data; refuses to run in production.
const YEAR = 2098;
const MONTH = 4;

test("payment submissions: client submit guards and superadmin approve/reject", async (t) => {
  if (process.env.NODE_ENV === "production") {
    t.skip("refusing to run against NODE_ENV=production (would mutate real billing data)");
    return;
  }

  await prisma.invoice.deleteMany({ where: { year: YEAR, month: MONTH } });
  const invoice = await prisma.invoice.create({ data: { year: YEAR, month: MONTH, amountCents: 1200000 } });

  const server = createApp().listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  const base = `http://localhost:${(server.address() as AddressInfo).port}/api/billing`;
  const admin = { Authorization: `Bearer ${signSuperadminToken()}`, "Content-Type": "application/json" };
  const asIcp = (role: "admin" | "editor") => ({
    Authorization: `Bearer ${createAccessToken({ sub: "billing-test", email: "billing-test@example.com", role })}`,
    "Content-Type": "application/json",
  });
  const client = asIcp("admin");
  const post = (path: string, body: unknown, headers: Record<string, string> = client) =>
    fetch(`${base}${path}`, { method: "POST", headers, body: JSON.stringify(body) });

  try {
    // Only signed-in ICP admins (and the superadmin) can use the billing site.
    assert.equal((await fetch(`${base}/invoices`)).status, 401);
    assert.equal((await fetch(`${base}/invoices`, { headers: asIcp("editor") })).status, 403);
    assert.equal((await fetch(`${base}/invoices`, { headers: client })).status, 200);
    assert.equal((await fetch(`${base}/invoices`, { headers: admin })).status, 200);

    // A receipt key that wasn't issued for this invoice is refused before anything is stored.
    const foreign = await post(`/invoices/${invoice.id}/submissions`, {
      referenceNumber: "REF-1",
      s3Key: "development/billing/receipts/someone-else/x.png",
      mimeType: "image/png",
    });
    assert.equal(foreign.status, 400);

    const nonImage = await post(`/invoices/${invoice.id}/receipt-upload-url`, {
      fileName: "x.exe",
      mimeType: "application/x-msdownload",
      sizeBytes: 10,
    });
    assert.equal(nonImage.status, 400);

    // Review needs the superadmin token.
    const rejected = await prisma.paymentSubmission.create({
      data: { invoiceId: invoice.id, referenceNumber: "REF-BAD", receiptS3Key: `test-${invoice.id}-a`, receiptMimeType: "image/png" },
    });
    assert.equal((await post(`/admin/submissions/${rejected.id}/reject`, {})).status, 401); // an ICP admin isn't the superadmin

    const rejectRes = await post(`/admin/submissions/${rejected.id}/reject`, { note: "Amount doesn't match" }, admin);
    assert.equal(rejectRes.status, 200);
    const afterReject = await prisma.paymentSubmission.findUniqueOrThrow({ where: { id: rejected.id } });
    assert.equal(afterReject.status, "Rejected");
    assert.equal(afterReject.reviewNote, "Amount doesn't match");
    assert.equal((await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status, "Unpaid");

    // The client says how much they sent; the amount is required.
    const noAmount = await post(`/invoices/${invoice.id}/submissions`, {
      referenceNumber: "REF-1",
      s3Key: `development/billing/receipts/${invoice.id}/x.png`,
      mimeType: "image/png",
    });
    assert.equal(noAmount.status, 400);

    // Approving needs the amount actually received.
    const half = await prisma.paymentSubmission.create({
      data: { invoiceId: invoice.id, referenceNumber: "REF-HALF", amountCents: 600000, receiptS3Key: `test-${invoice.id}-b`, receiptMimeType: "image/png" },
    });
    assert.equal((await post(`/admin/submissions/${half.id}/approve`, {}, admin)).status, 400);

    // Half of 12,000: the invoice stays open with the rest due.
    const firstApproval = await post(`/admin/submissions/${half.id}/approve`, { amountCents: 600000 }, admin);
    assert.equal(firstApproval.status, 200);
    assert.deepEqual(await firstApproval.json(), { id: half.id, status: "Approved", invoiceStatus: "Unpaid", balanceCents: 600000 });
    assert.equal((await post(`/admin/submissions/${half.id}/approve`, { amountCents: 600000 }, admin)).status, 409);

    const listed = (await (await fetch(`${base}/invoices`, { headers: client })).json()).items.find((i: { id: string }) => i.id === invoice.id);
    assert.equal(listed.status, "Unpaid");
    assert.equal(listed.paidCents, 600000);
    assert.equal(listed.balanceCents, 600000);
    assert.match(listed.payments[0].receiptNumber, /^RCP-\d{4}-\d{4,}$/);

    // Its receipt downloads as a PDF.
    const receipt = await fetch(`${base}/payments/${listed.payments[0].id}/receipt/pdf`, { headers: client });
    assert.equal(receipt.status, 200);
    assert.equal(receipt.headers.get("content-type"), "application/pdf");

    // The rest, recorded by hand, completes it.
    const rest = await post(`/admin/invoices/${invoice.id}/payments`, { amountCents: 600000 }, admin);
    assert.equal(rest.status, 201);
    const paid = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id }, include: { payments: true } });
    assert.equal(paid.status, "Paid");
    assert.ok(paid.paidAt);
    assert.equal(paid.payments.length, 2);
    assert.equal((await post(`/admin/invoices/${invoice.id}/payments`, { amountCents: 100 }, admin)).status, 409);

    // Once paid, the client can't start another submission.
    const late = await post(`/invoices/${invoice.id}/receipt-upload-url`, { fileName: "r.png", mimeType: "image/png", sizeBytes: 10 });
    assert.equal(late.status, 409);
  } finally {
    server.close();
    await prisma.invoice.deleteMany({ where: { year: YEAR, month: MONTH } });
    await prisma.billingAuditLogEntry.deleteMany({ where: { details: { contains: `${YEAR} –` } } });
  }
});
