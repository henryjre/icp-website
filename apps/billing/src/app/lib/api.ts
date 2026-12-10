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

// The client signs in with their ICP site account (admin role only). The session is kept across visits and the
// 15-minute access token is renewed with the refresh token, like the main site does.
const SESSION_KEY = "icp_billing_session";

export interface BillingSession {
  accessToken: string;
  refreshToken: string;
  email: string;
}

export function getSession(): BillingSession | null {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as BillingSession) : null;
  } catch {
    return null;
  }
}

function saveSession(session: BillingSession | null) {
  try {
    if (session) window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else window.localStorage.removeItem(SESSION_KEY);
  } catch {
    // Storage unavailable: the user just signs in again next time.
  }
}

async function errorFrom(response: Response, fallback: string): Promise<ApiClientError> {
  const body = (await response.json().catch(() => null)) as { message?: string } | null;
  return new ApiClientError(response.status, body?.message ?? fallback);
}

interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  user: { email: string; role: string | null };
}

export async function signIn(email: string, password: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!response.ok) throw await errorFrom(response, "Sign in failed");

  const payload = (await response.json()) as LoginResponse;
  if (payload.user.role !== "admin") {
    void revokeRefreshToken(payload.refreshToken);
    throw new ApiClientError(403, "This account doesn't have access to billing. Sign in with an ICP admin account.");
  }
  saveSession({ accessToken: payload.accessToken, refreshToken: payload.refreshToken, email: payload.user.email });
}

function revokeRefreshToken(refreshToken: string) {
  return fetch(`${API_BASE_URL}/auth/logout`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken }),
  }).catch(() => undefined);
}

/** The sign-in page, remembering the page to come back to; `expired` says why the client is there. */
export function loginUrl({ expired = false } = {}): string {
  const here = `${window.location.pathname}${window.location.search}`;
  const params = new URLSearchParams();
  if (expired) params.set("expired", "1");
  if (here !== "/" && !here.startsWith("/login")) params.set("next", here);
  const query = params.toString();
  return query ? `/login?${query}` : "/login";
}

export function signOut() {
  const session = getSession();
  saveSession(null);
  if (session) void revokeRefreshToken(session.refreshToken);
  window.location.assign("/login");
}

let refreshing: Promise<boolean> | null = null;

// One refresh at a time, shared by every request that got a 401 meanwhile.
function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    const session = getSession();
    if (!session) return false;
    const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: session.refreshToken }),
    }).catch(() => null);
    if (!response?.ok) return false;
    const payload = (await response.json()) as LoginResponse;
    saveSession({ accessToken: payload.accessToken, refreshToken: payload.refreshToken, email: payload.user.email });
    return true;
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

// fetch with the signed-in user's token; renews it once on a 401, and sends the user to sign in if that fails.
async function authorizedFetch(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
  const headers = new Headers(init.headers);
  const session = getSession();
  if (session) headers.set("Authorization", `Bearer ${session.accessToken}`);

  const response = await fetch(`${API_BASE_URL}${path}`, { ...init, headers });
  if (response.status === 401) {
    if (retry && (await refreshSession())) return authorizedFetch(path, init, false);
    saveSession(null);
    window.location.assign(loginUrl({ expired: true }));
  }
  return response;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await authorizedFetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (!response.ok) throw await errorFrom(response, "Request failed");
  return (await response.json()) as T;
}

async function requestBlob(path: string, fallback: string): Promise<Blob> {
  const response = await authorizedFetch(path, { method: "GET" });
  if (!response.ok) throw await errorFrom(response, fallback);
  return response.blob();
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
  lastPaymentReceivedAt?: string;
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

export type InvoiceStatus = "Unpaid" | "Paid";

export type SubmissionStatus = "Pending" | "Approved" | "Rejected";

export interface PaymentSubmission {
  id: string;
  status: SubmissionStatus;
  referenceNumber: string;
  /** What the client said they sent; null on submissions from before amounts were asked for. */
  amountCents: number | null;
  reviewNote: string | null;
  submittedAt: string;
  reviewedAt: string | null;
}

/** Money confirmed as received; each has a downloadable receipt. */
export interface Payment {
  id: string;
  receiptNumber: string;
  amountCents: number;
  receivedAt: string;
  referenceNumber: string | null;
}

export interface Invoice {
  id: string;
  year: number;
  month: number;
  amountCents: number;
  /** What the year's fee covers; null on invoices from before line items. */
  items: { label: string; amountCents: number }[] | null;
  status: InvoiceStatus;
  paidAt: string | null;
  submissions: PaymentSubmission[];
  payments: Payment[];
  /** Confirmed so far, and what's left (0 once paid). */
  paidCents: number;
  balanceCents: number;
}

interface InvoiceListResponse {
  items: Invoice[];
  total: number;
}

// The last of each response this tab received. Pages start from these, so moving between them shows the data at
// once instead of placeholders, and each page still refetches when it opens. Sign-out reloads the page, which
// clears them.
const lastLoaded: { overview?: BillingOverview; invoices?: Invoice[]; stats?: DoStats } = {};

export function lastSeen(): Readonly<typeof lastLoaded> {
  return lastLoaded;
}

export async function fetchBillingOverview(): Promise<BillingOverview> {
  return (lastLoaded.overview = await request<BillingOverview>("/billing/overview", { method: "GET" }));
}

export async function fetchDoStats(): Promise<DoStats> {
  return (lastLoaded.stats = await request<DoStats>("/billing/do-stats", { method: "GET" }));
}

export async function fetchInvoices(): Promise<Invoice[]> {
  const { items } = await request<InvoiceListResponse>("/billing/invoices", { method: "GET" });
  return (lastLoaded.invoices = items);
}

export function downloadInvoicePdf(id: string): Promise<Blob> {
  return requestBlob(`/billing/invoices/${id}/pdf`, "Failed to download invoice PDF");
}

export function downloadReceiptPdf(paymentId: string): Promise<Blob> {
  return requestBlob(`/billing/payments/${paymentId}/receipt/pdf`, "Failed to download the receipt");
}

export function downloadStatementPdf(): Promise<Blob> {
  return requestBlob("/billing/invoices/statement/pdf", "Failed to download statement PDF");
}

// Uploads the receipt straight to storage, then records the submission for the admin to review.
export async function submitPayment(invoiceId: string, referenceNumber: string, amountCents: number, receipt: File): Promise<PaymentSubmission> {
  const { uploadUrl, s3Key } = await request<{ uploadUrl: string; s3Key: string }>(
    `/billing/invoices/${invoiceId}/receipt-upload-url`,
    {
      method: "POST",
      body: JSON.stringify({ fileName: receipt.name, mimeType: receipt.type, sizeBytes: receipt.size }),
    },
  );

  const upload = await fetch(uploadUrl, { method: "PUT", headers: { "Content-Type": receipt.type }, body: receipt });
  if (!upload.ok) {
    throw new ApiClientError(upload.status, "The receipt failed to upload. Please try again.");
  }

  return request<PaymentSubmission>(`/billing/invoices/${invoiceId}/submissions`, {
    method: "POST",
    body: JSON.stringify({ referenceNumber, amountCents, s3Key, mimeType: receipt.type }),
  });
}
