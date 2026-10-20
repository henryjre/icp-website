import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { useAuth } from "../lib/authContext";
import {
  ApiClientError,
  createPaymentMethod,
  deletePaymentMethod,
  fetchPaymentMethods,
  requestPaymentMethodUploadUrl,
  updatePaymentMethod,
  type PaymentMethod,
  type PaymentMethodType,
} from "../lib/api";
import { getUploadErrorMessage, uploadToPresignedUrl } from "../lib/uploads";

const PAYMENT_METHOD_TYPES: PaymentMethodType[] = ["Bank", "QRPh", "Ewallet"];

interface FormState {
  id: string | null;
  type: PaymentMethodType;
  label: string;
  details: string;
  imageUrl: string;
  sortOrder: string;
}

const EMPTY_FORM: FormState = {
  id: null,
  type: "Bank",
  label: "",
  details: "",
  imageUrl: "",
  sortOrder: "0",
};

export default function PaymentMethods() {
  const { token, logout } = useAuth();
  const [methods, setMethods] = useState<PaymentMethod[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  async function load() {
    if (!token) return;
    try {
      const { items } = await fetchPaymentMethods(token);
      setMethods(items);
      setListError(null);
    } catch (err) {
      setListError(err instanceof ApiClientError ? err.message : "Failed to load payment methods.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  function startEdit(method: PaymentMethod) {
    setForm({
      id: method.id,
      type: method.type,
      label: method.label,
      details: method.details,
      imageUrl: method.imageUrl ?? "",
      sortOrder: String(method.sortOrder),
    });
    setFormError(null);
  }

  function resetForm() {
    setForm(EMPTY_FORM);
    setFormError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file || !token) return;

    setUploading(true);
    setFormError(null);
    try {
      const { uploadUrl, publicUrl } = await requestPaymentMethodUploadUrl(token, file.name, file.type);
      await uploadToPresignedUrl(uploadUrl, file, { acl: "public-read", contentType: file.type });
      setForm((prev) => ({ ...prev, imageUrl: publicUrl }));
    } catch (err) {
      setFormError(getUploadErrorMessage(err, "image"));
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;

    const sortOrderNumber = Number.parseInt(form.sortOrder, 10);
    if (!form.label.trim() || !form.details.trim()) {
      setFormError("Label and details are required.");
      return;
    }

    setSubmitting(true);
    setFormError(null);

    try {
      const input = {
        type: form.type,
        label: form.label.trim(),
        details: form.details.trim(),
        imageUrl: form.imageUrl.trim() ? form.imageUrl.trim() : undefined,
        sortOrder: Number.isNaN(sortOrderNumber) ? undefined : sortOrderNumber,
      };

      if (form.id) {
        await updatePaymentMethod(token, form.id, input);
      } else {
        await createPaymentMethod(token, input);
      }

      resetForm();
      await load();
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : "Failed to save payment method.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(id: string) {
    if (!token) return;
    if (!window.confirm("Delete this payment method?")) return;

    try {
      await deletePaymentMethod(token, id);
      if (form.id === id) resetForm();
      await load();
    } catch (err) {
      setListError(err instanceof ApiClientError ? err.message : "Failed to delete payment method.");
    }
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-start justify-between px-6 py-6">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">ICP-FNET Engineering Admin</h1>
            <p className="text-sm text-slate-500">Payment methods</p>
            <nav className="mt-3 flex gap-4 text-sm font-medium text-slate-500">
              <Link to="/" className="hover:text-slate-900">
                Overview
              </Link>
              <Link to="/payment-methods" className="text-slate-900">
                Payment Methods
              </Link>
              <Link to="/subscription" className="hover:text-slate-900">
                Subscription
              </Link>
              <Link to="/invoices" className="hover:text-slate-900">
                Invoices
              </Link>
              <Link to="/audit-log" className="hover:text-slate-900">
                Audit Log
              </Link>
              <Link to="/site-access" className="hover:text-slate-900">
                Site Access
              </Link>
            </nav>
          </div>
          <button
            type="button"
            onClick={logout}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100"
          >
            Sign out
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-6 py-10 space-y-10">
        <section>
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-slate-500">
            {form.id ? "Edit payment method" : "Add payment method"}
          </h2>
          <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-sm font-medium text-slate-700" htmlFor="type">
                  Type
                </label>
                <select
                  id="type"
                  value={form.type}
                  onChange={(event) => setForm((prev) => ({ ...prev, type: event.target.value as PaymentMethodType }))}
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
                >
                  {PAYMENT_METHOD_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700" htmlFor="sortOrder">
                  Sort order
                </label>
                <input
                  id="sortOrder"
                  type="number"
                  value={form.sortOrder}
                  onChange={(event) => setForm((prev) => ({ ...prev, sortOrder: event.target.value }))}
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700" htmlFor="label">
                Label
              </label>
              <input
                id="label"
                type="text"
                value={form.label}
                onChange={(event) => setForm((prev) => ({ ...prev, label: event.target.value }))}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700" htmlFor="details">
                Details
              </label>
              <textarea
                id="details"
                value={form.details}
                onChange={(event) => setForm((prev) => ({ ...prev, details: event.target.value }))}
                rows={3}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700" htmlFor="image">
                Image (e.g. QR code)
              </label>
              <input
                id="image"
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                disabled={uploading}
                className="mt-1 block w-full text-sm text-slate-600"
              />
              {uploading ? <p className="mt-1 text-xs text-slate-400">Uploading…</p> : null}
              {form.imageUrl ? (
                <div className="mt-2 flex items-center gap-3">
                  <img src={form.imageUrl} alt="Payment method" className="h-16 w-16 rounded-lg border border-slate-200 object-cover" />
                  <p className="break-all text-xs text-slate-400">{form.imageUrl}</p>
                </div>
              ) : null}
            </div>

            {formError ? (
              <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{formError}</p>
            ) : null}

            <div className="flex gap-3">
              <button
                type="submit"
                disabled={submitting || uploading}
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? "Saving…" : form.id ? "Save changes" : "Add payment method"}
              </button>
              {form.id ? (
                <button
                  type="button"
                  onClick={resetForm}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
              ) : null}
            </div>
          </form>
        </section>

        <section>
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-slate-500">Current payment methods</h2>
          {loading ? (
            <p className="text-slate-500">Loading…</p>
          ) : listError ? (
            <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{listError}</p>
          ) : methods && methods.length > 0 ? (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
              <ul className="divide-y divide-slate-100">
                {methods.map((method) => (
                  <li key={method.id} className="flex items-center justify-between gap-4 px-5 py-4">
                    <div className="flex items-center gap-3">
                      {method.imageUrl ? (
                        <img src={method.imageUrl} alt={method.label} className="h-10 w-10 rounded-lg border border-slate-200 object-cover" />
                      ) : null}
                      <div>
                        <p className="text-sm font-medium text-slate-900">
                          {method.label} <span className="text-xs font-normal text-slate-400">({method.type})</span>
                        </p>
                        <p className="mt-0.5 text-sm text-slate-500">{method.details}</p>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => startEdit(method)}
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(method.id)}
                        className="rounded-lg border border-red-200 px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-red-50"
                      >
                        Delete
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-slate-500">No payment methods yet.</p>
          )}
        </section>
      </main>
    </div>
  );
}
