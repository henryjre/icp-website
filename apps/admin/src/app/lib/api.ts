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

/** Fired when the server rejects the superadmin token (expired after 12h, or the secret changed). */
export const SESSION_EXPIRED_EVENT = "icp-admin:session-expired";

function reportIfExpired(status: number) {
  if (status === 401) window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
}

function authHeaders(token: string): HeadersInit {
  return { Authorization: `Bearer ${token}` };
}

export type PaymentMethodType = "Bank" | "QRPh" | "Ewallet" | "Check";

export interface PaymentMethod {
  id: string;
  type: PaymentMethodType;
  label: string;
  details: string;
  imageUrl: string | null;
  logoUrl: string | null;
  brandColor: string | null;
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
  /** Storage the Spaces plan includes; usage past it is billed, not blocked. */
  spacesIncludedBytes: number;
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
  items: LineItem[] | null;
  status: InvoiceStatus;
  paidAt: string | null;
  createdAt: string;
  /** Newest first. */
  submissions: InvoiceSubmission[];
  /** Confirmed payments, oldest first. */
  payments: InvoicePayment[];
  paidCents: number;
  /** What's left; 0 once paid. */
  balanceCents: number;
}

export interface InvoicePayment {
  id: string;
  receiptNumber: string;
  amountCents: number;
  receivedAt: string;
  referenceNumber: string | null;
}

export interface InvoiceSubmission {
  id: string;
  status: "Pending" | "Approved" | "Rejected";
  referenceNumber: string;
  /** What the client said they sent; null on older submissions. */
  amountCents: number | null;
  reviewNote: string | null;
  submittedAt: string;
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
  imageUrl?: string | null;
  logoUrl?: string | null;
  brandColor?: string | null;
  sortOrder?: number;
}

export type UpdatePaymentMethodInput = Partial<CreatePaymentMethodInput>;

export interface LineItem {
  label: string;
  amountCents: number;
}

export interface SubscriptionConfig {
  /** null until the first price is set. */
  amountCents: number | null;
  /** null when nothing is set, or for a price set before line items existed. */
  items: LineItem[] | null;
}

export interface SubscriptionHistoryEntry {
  id: string;
  amountCents: number;
  items: LineItem[] | null;
  effectiveFrom: string;
  /** Billing years (April of) invoiced at this price. */
  invoiceYears: number[];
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
  /** True when entries older than the last one exist. */
  hasMore: boolean;
}

export interface SiteAccessStatus {
  /** True while the kill switch is engaged (site blocked). */
  on: boolean;
  /** Recent blocks and restores, newest first. Only the GET returns this. */
  history?: { id: string; blocked: boolean; at: string }[];
}

export function login(email: string, password: string): Promise<LoginResponse> {
  return request<LoginResponse>("/billing/admin/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export function fetchBillingOverview(token: string): Promise<BillingOverview> {
  return requestWithAuth<BillingOverview>("/billing/overview", token, { method: "GET" });
}

export function fetchDoStats(token: string): Promise<DoStats> {
  return requestWithAuth<DoStats>("/billing/do-stats", token, { method: "GET" });
}

export function fetchInvoices(token: string): Promise<InvoiceListResponse> {
  return requestWithAuth<InvoiceListResponse>("/billing/invoices", token, { method: "GET" });
}

// Attaches the superadmin bearer token; every billing route needs one.
export function requestWithAuth<T>(path: string, token: string, init?: RequestInit): Promise<T> {
  return request<T>(path, {
    ...init,
    headers: {
      ...authHeaders(token),
      ...init?.headers,
    },
  }).catch((error: unknown) => {
    if (error instanceof ApiClientError) reportIfExpired(error.status);
    throw error;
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

export function fetchSubscriptionHistory(token: string): Promise<{ items: SubscriptionHistoryEntry[] }> {
  return requestWithAuth<{ items: SubscriptionHistoryEntry[] }>("/billing/admin/subscription/history", token, { method: "GET" });
}

export function updateSubscription(token: string, items: LineItem[]): Promise<SubscriptionConfig> {
  return requestWithAuth<SubscriptionConfig>("/billing/admin/subscription", token, {
    method: "PUT",
    body: JSON.stringify({ items }),
  });
}

// ---------------------------------------------------------------------------
// Invoices — admin actions (Task 13)
// ---------------------------------------------------------------------------

/** A payment that arrived without a report from the client, or part of one. */
export function recordPayment(token: string, invoiceId: string, amountCents: number, referenceNumber: string): Promise<void> {
  return requestWithAuth(`/billing/admin/invoices/${invoiceId}/payments`, token, {
    method: "POST",
    body: JSON.stringify(referenceNumber.trim() ? { amountCents, referenceNumber: referenceNumber.trim() } : { amountCents }),
  });
}

/**
 * Downloads an invoice PDF as a Blob. The endpoint requires a bearer
 * token, so it cannot be linked to directly with a plain <a href> — the
 * caller is responsible for turning the Blob into an object URL and
 * triggering a download (or opening it) in the browser.
 */
export function downloadInvoicePdf(token: string, id: string): Promise<Blob> {
  return downloadPdf(token, `/billing/admin/invoices/${id}/pdf`, "Failed to download invoice PDF");
}

/** A payment's receipt, the same document the client gets. */
export function downloadReceiptPdf(token: string, paymentId: string): Promise<Blob> {
  return downloadPdf(token, `/billing/payments/${paymentId}/receipt/pdf`, "Failed to download the receipt");
}

async function downloadPdf(token: string, path: string, fallbackMessage: string): Promise<Blob> {
  const response = await fetch(`${API_BASE_URL}${path}`, { method: "GET", headers: authHeaders(token) });
  if (!response.ok) {
    reportIfExpired(response.status);
    const body = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new ApiClientError(response.status, body?.message ?? fallbackMessage);
  }
  return response.blob();
}

// ---------------------------------------------------------------------------
// Payment submissions: client-reported payments awaiting review
// ---------------------------------------------------------------------------

export type SubmissionStatus = "Pending" | "Approved" | "Rejected";

export interface PaymentSubmission {
  id: string;
  invoiceId: string;
  referenceNumber: string;
  receiptMimeType: string;
  receiptUrl: string;
  /** What the client said they sent; null on older submissions. */
  amountCents: number | null;
  status: SubmissionStatus;
  reviewNote: string | null;
  submittedAt: string;
  reviewedAt: string | null;
  invoice: Pick<Invoice, "id" | "year" | "month" | "amountCents" | "status" | "paidCents" | "balanceCents">;
}

export function fetchSubmissions(token: string): Promise<{ items: PaymentSubmission[]; total: number }> {
  return requestWithAuth("/billing/admin/submissions", token, { method: "GET" });
}

/** `amountCents` is what actually arrived, as seen in the account. */
export function approveSubmission(token: string, id: string, amountCents: number): Promise<void> {
  return requestWithAuth(`/billing/admin/submissions/${id}/approve`, token, { method: "POST", body: JSON.stringify({ amountCents }) });
}

export function rejectSubmission(token: string, id: string, note: string): Promise<void> {
  return requestWithAuth(`/billing/admin/submissions/${id}/reject`, token, {
    method: "POST",
    body: JSON.stringify(note.trim() ? { note: note.trim() } : {}),
  });
}

// ---------------------------------------------------------------------------
// Audit log (Task 14)
// ---------------------------------------------------------------------------

export function fetchAuditLog(token: string, before?: string): Promise<AuditLogListResponse> {
  const query = before ? `?before=${encodeURIComponent(before)}` : "";
  return requestWithAuth<AuditLogListResponse>(`/billing/admin/audit-log${query}`, token, { method: "GET" });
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
