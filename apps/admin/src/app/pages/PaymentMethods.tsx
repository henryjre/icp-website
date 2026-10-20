import { useEffect, useRef, useState, type FormEvent } from "react";
import { useAuth } from "../lib/authContext";
import { Sidebar } from "../components/Sidebar";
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
  const { token } = useAuth();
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
    <div className="flex min-h-screen w-full bg-brand-bg">
      <Sidebar />

      <main className="min-w-0 flex-[999_1_820px] px-9 py-8 space-y-7">
        <h1 className="text-xl font-bold text-brand-primary">Payment methods</h1>

        <section>
          <h2 className="mb-3 text-[13px] font-bold text-brand-primary">
            {form.id ? "Edit payment method" : "Add payment method"}
          </h2>
          <form onSubmit={handleSubmit} className="space-y-4 rounded-2xl border border-brand-border bg-white p-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-brand-text-muted" htmlFor="type">
                  Type
                </label>
                <select
                  id="type"
                  value={form.type}
                  onChange={(event) => setForm((prev) => ({ ...prev, type: event.target.value as PaymentMethodType }))}
                  className="mt-1 block w-full rounded-lg border border-brand-border bg-brand-bg px-3 py-2 text-sm text-brand-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/20"
                >
                  {PAYMENT_METHOD_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-brand-text-muted" htmlFor="sortOrder">
                  Sort order
                </label>
                <input
                  id="sortOrder"
                  type="number"
                  value={form.sortOrder}
                  onChange={(event) => setForm((prev) => ({ ...prev, sortOrder: event.target.value }))}
                  className="mt-1 block w-full rounded-lg border border-brand-border bg-brand-bg px-3 py-2 text-sm text-brand-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/20"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-brand-text-muted" htmlFor="label">
                Label
              </label>
              <input
                id="label"
                type="text"
                value={form.label}
                onChange={(event) => setForm((prev) => ({ ...prev, label: event.target.value }))}
                className="mt-1 block w-full rounded-lg border border-brand-border bg-brand-bg px-3 py-2 text-sm text-brand-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/20"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-brand-text-muted" htmlFor="details">
                Details
              </label>
              <textarea
                id="details"
                value={form.details}
                onChange={(event) => setForm((prev) => ({ ...prev, details: event.target.value }))}
                rows={3}
                className="mt-1 block w-full rounded-lg border border-brand-border bg-brand-bg px-3 py-2 text-sm text-brand-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/20"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-brand-text-muted" htmlFor="image">
                Image (e.g. QR code)
              </label>
              <input
                id="image"
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                disabled={uploading}
                className="mt-1 block w-full text-sm text-brand-text-muted"
              />
              {uploading ? <p className="mt-1 text-xs text-brand-text-muted">Uploading…</p> : null}
              {form.imageUrl ? (
                <div className="mt-2 flex items-center gap-3">
                  <img src={form.imageUrl} alt="Payment method" className="h-16 w-16 rounded-lg border border-brand-border object-cover" />
                  <p className="break-all text-xs text-brand-text-muted">{form.imageUrl}</p>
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
                className="min-h-10 rounded-lg bg-brand-primary px-4 text-sm font-bold text-white transition-colors hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? "Saving…" : form.id ? "Save changes" : "Add payment method"}
              </button>
              {form.id ? (
                <button
                  type="button"
                  onClick={resetForm}
                  className="min-h-10 rounded-lg border border-brand-border px-4 text-sm font-semibold text-brand-text-muted transition-colors hover:bg-brand-bg"
                >
                  Cancel
                </button>
              ) : null}
            </div>
          </form>
        </section>

        <section>
          <h2 className="mb-3 text-[13px] font-bold text-brand-primary">Current payment methods</h2>
          {loading ? (
            <p className="text-sm text-slate-400">Loading…</p>
          ) : listError ? (
            <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{listError}</p>
          ) : methods && methods.length > 0 ? (
            <div className="overflow-hidden rounded-2xl border border-brand-border bg-white">
              {methods.map((method, idx) => (
                <div
                  key={method.id}
                  className={`flex items-center justify-between gap-4 px-5 py-4 ${
                    idx < methods.length - 1 ? "border-b border-brand-bg" : ""
                  }`}
                >
                  <div className="flex items-center gap-3">
                    {method.imageUrl ? (
                      <img src={method.imageUrl} alt={method.label} className="h-10 w-10 rounded-lg border border-brand-border object-cover" />
                    ) : null}
                    <div>
                      <p className="text-sm font-semibold text-brand-primary">
                        {method.label} <span className="text-xs font-normal text-brand-text-muted">({method.type})</span>
                      </p>
                      <p className="mt-0.5 text-sm text-brand-text-muted">{method.details}</p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => startEdit(method)}
                      className="min-h-8 rounded-lg border border-brand-border px-3 text-xs font-semibold text-brand-text-muted transition-colors hover:bg-brand-bg"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(method.id)}
                      className="min-h-8 rounded-lg border border-red-200 px-3 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-slate-400">No payment methods yet.</p>
          )}
        </section>
      </main>
    </div>
  );
}
