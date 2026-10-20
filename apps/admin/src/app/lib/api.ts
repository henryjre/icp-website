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
