// Minimal typed-fetch client for the public billing site.
//
// Mirrors the convention used in apps/web/src/app/lib/api/client.ts
// (VITE_API_BASE_URL env var + an ApiClientError class), but defines its
// own small local response types instead of importing from @icp/shared,
// since this app only ever talks to the handful of public /api/billing/*
// endpoints.

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:4000/api";

export class ApiClientError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...init?.headers,
    },
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new ApiClientError(response.status, body?.message ?? "Request failed");
  }

  return (await response.json()) as T;
}

export type PaymentMethodType = "Bank" | "QRPh" | "Ewallet";

export interface PaymentMethod {
  id: string;
  type: PaymentMethodType;
  label: string;
  details: string;
  imageUrl: string | null;
  sortOrder: number;
}

export interface BillingOverview {
  outstandingBalanceCents: number;
  nextBillingDate: string;
  paymentMethods: PaymentMethod[];
  lastPaymentReceivedAt?: string;
}

export interface DoStats {
  cpuPercent: number;
  ramUsedBytes: number;
  ramTotalBytes: number;
  diskUsedBytes: number;
  diskTotalBytes: number;
  spacesUsedBytes: number;
}

export type InvoiceStatus = "Unpaid" | "Paid";

export interface Invoice {
  id: string;
  year: number;
  month: number;
  amountCents: number;
  status: InvoiceStatus;
  paidAt: string | null;
}

interface InvoiceListResponse {
  items: Invoice[];
  total: number;
}

export function fetchBillingOverview(): Promise<BillingOverview> {
  return request<BillingOverview>("/billing/overview", { method: "GET" });
}

export function fetchDoStats(): Promise<DoStats> {
  return request<DoStats>("/billing/do-stats", { method: "GET" });
}

export async function fetchInvoices(): Promise<Invoice[]> {
  const { items } = await request<InvoiceListResponse>("/billing/invoices", { method: "GET" });
  return items;
}

export async function downloadInvoicePdf(id: string): Promise<Blob> {
  const response = await fetch(`${API_BASE_URL}/billing/invoices/${id}/pdf`, { method: "GET" });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new ApiClientError(response.status, body?.message ?? "Failed to download invoice PDF");
  }

  return response.blob();
}

export type HitPayMethod = "card" | "gcash" | "qrph" | "instapay";

export function createHitPayPaymentRequest(method: HitPayMethod): Promise<{ checkoutUrl: string }> {
  return request<{ checkoutUrl: string }>("/billing/pay/create", {
    method: "POST",
    body: JSON.stringify({ method }),
  });
}

export async function downloadStatementPdf(): Promise<Blob> {
  const response = await fetch(`${API_BASE_URL}/billing/invoices/statement/pdf`, { method: "GET" });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new ApiClientError(response.status, body?.message ?? "Failed to download statement PDF");
  }

  return response.blob();
}
