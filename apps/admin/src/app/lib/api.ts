// Minimal typed-fetch client for the admin dashboard.
//
// Mirrors apps/billing/src/app/lib/api.ts (VITE_API_BASE_URL env var + an
// ApiClientError class) but adds a bearer-token attach for admin-only
// routes. The token itself is supplied by the caller (authContext) on
// each request rather than being read from storage here, so this module
// has no knowledge of where/how the token is persisted.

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

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

function authHeaders(token: string): HeadersInit {
  return { Authorization: `Bearer ${token}` };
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
  lastPaymentReceivedAt: string | null;
}

export interface DoStats {
  cpuPercent: number;
  ramUsedBytes: number;
  ramTotalBytes: number;
  diskUsedBytes: number;
  diskTotalBytes: number;
  spacesUsedBytes: number;
}

export interface LoginResponse {
  token: string;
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

export interface PaymentMethodListResponse {
  items: PaymentMethod[];
  total: number;
}

export interface CreatePaymentMethodInput {
  type: PaymentMethodType;
  label: string;
  details: string;
  imageUrl?: string;
  sortOrder?: number;
}

export type UpdatePaymentMethodInput = Partial<CreatePaymentMethodInput>;

export interface SubscriptionConfig {
  amountCents: number;
}

export interface UploadUrlResponse {
  uploadUrl: string;
  publicUrl: string;
}

export interface BillingAuditLogEntry {
  id: string;
  action: string;
  details: string;
  occurredAt: string;
}

export interface AuditLogListResponse {
  items: BillingAuditLogEntry[];
  total: number;
}

export interface SiteAccessStatus {
  on: boolean;
}

export function login(email: string, password: string): Promise<LoginResponse> {
  return request<LoginResponse>("/billing/admin/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export function fetchBillingOverview(): Promise<BillingOverview> {
  return request<BillingOverview>("/billing/overview", { method: "GET" });
}

export function fetchDoStats(): Promise<DoStats> {
  return request<DoStats>("/billing/do-stats", { method: "GET" });
}

export function fetchInvoices(): Promise<InvoiceListResponse> {
  return request<InvoiceListResponse>("/billing/invoices", { method: "GET" });
}

// Reserved for Tasks 13-14 (admin-only mutations): a thin helper for
// attaching the bearer token to a request once those pages exist.
export function requestWithAuth<T>(path: string, token: string, init?: RequestInit): Promise<T> {
  return request<T>(path, {
    ...init,
    headers: {
      ...authHeaders(token),
      ...init?.headers,
    },
  });
}

// ---------------------------------------------------------------------------
// Payment methods (Task 13)
// ---------------------------------------------------------------------------

export function fetchPaymentMethods(token: string): Promise<PaymentMethodListResponse> {
  return requestWithAuth<PaymentMethodListResponse>("/billing/admin/payment-methods", token, { method: "GET" });
}

export function createPaymentMethod(token: string, input: CreatePaymentMethodInput): Promise<PaymentMethod> {
  return requestWithAuth<PaymentMethod>("/billing/admin/payment-methods", token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updatePaymentMethod(
  token: string,
  id: string,
  input: UpdatePaymentMethodInput,
): Promise<PaymentMethod> {
  return requestWithAuth<PaymentMethod>(`/billing/admin/payment-methods/${id}`, token, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deletePaymentMethod(token: string, id: string): Promise<void> {
  return requestWithAuth<void>(`/billing/admin/payment-methods/${id}`, token, { method: "DELETE" });
}

export function requestPaymentMethodUploadUrl(
  token: string,
  fileName: string,
  mimeType: string,
): Promise<UploadUrlResponse> {
  return requestWithAuth<UploadUrlResponse>("/billing/admin/payment-methods/upload-url", token, {
    method: "POST",
    body: JSON.stringify({ fileName, mimeType }),
  });
}

// ---------------------------------------------------------------------------
// Subscription (Task 13)
// ---------------------------------------------------------------------------

export function fetchSubscription(token: string): Promise<SubscriptionConfig> {
  return requestWithAuth<SubscriptionConfig>("/billing/admin/subscription", token, { method: "GET" });
}

export function updateSubscription(token: string, amountCents: number): Promise<SubscriptionConfig> {
  return requestWithAuth<SubscriptionConfig>("/billing/admin/subscription", token, {
    method: "PUT",
    body: JSON.stringify({ amountCents }),
  });
}

// ---------------------------------------------------------------------------
// Invoices — admin actions (Task 13)
// ---------------------------------------------------------------------------

export function markInvoicePaid(token: string, id: string): Promise<Invoice> {
  return requestWithAuth<Invoice>(`/billing/admin/invoices/${id}/mark-paid`, token, { method: "POST" });
}

/**
 * Downloads an invoice PDF as a Blob. The endpoint requires a bearer
 * token, so it cannot be linked to directly with a plain <a href> — the
 * caller is responsible for turning the Blob into an object URL and
 * triggering a download (or opening it) in the browser.
 */
export async function downloadInvoicePdf(token: string, id: string): Promise<Blob> {
  const response = await fetch(`${API_BASE_URL}/billing/admin/invoices/${id}/pdf`, {
    method: "GET",
    headers: authHeaders(token),
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new ApiClientError(response.status, body?.message ?? "Failed to download invoice PDF");
  }

  return response.blob();
}

// ---------------------------------------------------------------------------
// Audit log (Task 14)
// ---------------------------------------------------------------------------

export function fetchAuditLog(token: string): Promise<AuditLogListResponse> {
  return requestWithAuth<AuditLogListResponse>("/billing/admin/audit-log", token, { method: "GET" });
}

// ---------------------------------------------------------------------------
// Site access / production kill switch (Task 14)
// ---------------------------------------------------------------------------

export function fetchSiteAccessStatus(token: string): Promise<SiteAccessStatus> {
  return requestWithAuth<SiteAccessStatus>("/billing/admin/site-access", token, { method: "GET" });
}

export function setSiteAccess(token: string, on: boolean): Promise<SiteAccessStatus> {
  return requestWithAuth<SiteAccessStatus>("/billing/admin/site-access", token, {
    method: "POST",
    body: JSON.stringify({ on }),
  });
}
