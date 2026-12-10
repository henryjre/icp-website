import { useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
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
import { logoColorFromFile, methodTones } from "../lib/logoColor";
import { withViewTransition } from "../lib/motion";
import { FIELD, FOCUS } from "../components/ui";

// Same tints and glyphs the client sees on the billing site's Pay page, so the two sides read as one system.
const TYPE_META: Record<
  PaymentMethodType,
  {
    name: string;
    bg: string;
    fg: string;
    labelHint: string;
    nameLabel: string;
    nameHint: string;
    numberLabel: string;
    numberHint: string;
    glyph: JSX.Element;
  }
> = {
  Bank: {
    name: "Bank transfer",
    bg: "#e8edfc",
    fg: "#1a237e",
    labelHint: "e.g. BDO Savings",
    nameLabel: "Account name",
    nameHint: "e.g. ICP-FNET Engineering",
    numberLabel: "Account number",
    numberHint: "e.g. 0012 3456 7890",
    glyph: (
      <>
        <rect x="3" y="7" width="18" height="12" rx="1" />
        <path d="M3 10h18M7 15h4" />
      </>
    ),
  },
  QRPh: {
    name: "QRPh",
    bg: "#d6f0fb",
    fg: "#1d7fab",
    labelHint: "e.g. Scan to pay with any bank app",
    nameLabel: "Account name",
    nameHint: "Who the QR pays, e.g. ICP-FNET Engineering",
    numberLabel: "Account number",
    numberHint: "Optional if the QR code is enough",
    glyph: (
      <>
        <rect x="4" y="4" width="16" height="16" rx="2" />
        <path d="M9 9h.01M15 9h.01M9 15h.01M15 15h.01" />
      </>
    ),
  },
  Ewallet: {
    name: "E-wallet",
    bg: "#e8f6e0",
    fg: "#3f8a22",
    labelHint: "e.g. GCash",
    nameLabel: "Account name",
    nameHint: "Registered name, e.g. Juan Dela Cruz",
    numberLabel: "Account number",
    numberHint: "e.g. 0917 123 4567",
    glyph: (
      <>
        <rect x="2" y="6" width="20" height="14" rx="2" />
        <circle cx="17" cy="13" r="2" />
      </>
    ),
  },
  Check: {
    name: "Check",
    bg: "#fdf3d0",
    fg: "#8a6100",
    labelHint: "e.g. Company check",
    nameLabel: "Checks may be made payable to",
    nameHint: "e.g. ICP-FNET Engineering",
    numberLabel: "Pickup or delivery details",
    numberHint: "e.g. Deliver to G/F Robinsons Starmills, San Fernando",
    glyph: (
      <>
        <rect x="2" y="6" width="20" height="12" rx="1.5" />
        <path d="M6 14h5M14 14l1.5 1.5L19 12" />
      </>
    ),
  },
};

const TYPE_ORDER: PaymentMethodType[] = ["Bank", "QRPh", "Ewallet", "Check"];

interface FormState {
  id: string | null;
  type: PaymentMethodType;
  label: string;
  accountName: string;
  accountNumber: string;
  imageUrl: string;
  logoUrl: string;
  brandColor: string;
}

const EMPTY_FORM: FormState = { id: null, type: "Bank", label: "", accountName: "", accountNumber: "", imageUrl: "", logoUrl: "", brandColor: "" };

// Stored as the method's `details`: the account name on the first line, the number on the second, which is how
// the client's Pay page already shows it. Older methods with free-text details split the same way.
// Checks label the payee on the client's card, since a bare name doesn't say what it's for.
const CHECK_PAYEE_PREFIX = "Checks may be made payable to: ";

function joinDetails(form: FormState): string {
  const name = form.accountName.trim();
  const first = name && form.type === "Check" ? `${CHECK_PAYEE_PREFIX}${name}` : name;
  return [first, form.accountNumber.trim()].filter(Boolean).join("\n");
}

function splitDetails(details: string): { accountName: string; accountNumber: string } {
  const [first = "", ...rest] = details.split("\n");
  const accountName = first.startsWith(CHECK_PAYEE_PREFIX) ? first.slice(CHECK_PAYEE_PREFIX.length) : first;
  return { accountName, accountNumber: rest.join("\n") };
}

// A method's colours: from its logo when it has one, otherwise its type's.
function methodColors(type: PaymentMethodType, brandColor?: string | null) {
  return brandColor ? methodTones(brandColor) : { bg: TYPE_META[type].bg, fg: TYPE_META[type].fg, border: null };
}

function TypeIcon({ type, size = 34 }: { type: PaymentMethodType; size?: number }) {
  const meta = TYPE_META[type];
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-[9px]"
      style={{ width: size, height: size, backgroundColor: meta.bg }}
      aria-hidden="true"
    >
      <svg width={size / 2} height={size / 2} viewBox="0 0 24 24" fill="none" stroke={meta.fg} strokeWidth={2}>
        {meta.glyph}
      </svg>
    </span>
  );
}

// The method's logo on a tint of its colour when it has one, otherwise its type icon.
function MethodMark({
  type,
  logoUrl,
  brandColor,
  size = 34,
}: {
  type: PaymentMethodType;
  logoUrl?: string | null;
  brandColor?: string | null;
  size?: number;
}) {
  if (!logoUrl) return <TypeIcon type={type} size={size} />;
  const colors = methodColors(type, brandColor);
  return (
    <img
      src={logoUrl}
      alt=""
      className="shrink-0 rounded-[9px] border object-contain p-1"
      style={{ width: size, height: size, backgroundColor: colors.bg, borderColor: colors.border ?? "var(--brand-border)" }}
    />
  );
}

// An image upload: a drop area when empty, a thumbnail with Replace and Remove once set.
function ImageField({
  id,
  label,
  hint,
  url,
  uploading,
  onFile,
  onRemove,
}: {
  id: string;
  label: string;
  hint: string;
  url: string;
  uploading: boolean;
  onFile: (file: File) => void;
  onRemove: () => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragOver, setDragOver] = useState(false);

  function handleDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragOver(false);
    const file = event.dataTransfer.files?.[0];
    if (file) onFile(file);
  }

  return (
    <div>
      <span className="block text-xs font-semibold text-brand-text-muted" id={`${id}Label`}>
        {label}
      </span>
      {url ? (
        <div className="mt-1.5 flex items-center gap-3 rounded-xl border border-brand-border p-2.5">
          <img src={url} alt="" className="h-14 w-14 rounded-lg bg-brand-bg object-contain" />
          <span className="min-w-0 flex-1 text-xs text-brand-text-muted">{uploading ? "Uploading…" : "Uploaded"}</span>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={uploading}
            className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold text-brand-secondary transition-colors hover:bg-brand-bg ${FOCUS}`}
          >
            Replace
          </button>
          <button
            type="button"
            onClick={() => {
              onRemove();
              if (inputRef.current) inputRef.current.value = "";
            }}
            className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50 ${FOCUS}`}
          >
            Remove
          </button>
        </div>
      ) : (
        <label
          htmlFor={id}
          onDragOver={(event) => {
            event.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
          className={`mt-1.5 flex cursor-pointer flex-col items-center gap-1 rounded-xl border border-dashed px-4 py-4 text-center transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-secondary ${
            dragOver ? "border-brand-secondary bg-sky-50" : "border-brand-primary/25 hover:bg-brand-bg"
          }`}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#1d7fab" strokeWidth={2} aria-hidden="true">
            <path d="M12 16V4m0 0l-4 4m4-4l4 4M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2" />
          </svg>
          <span className="text-[13px] font-semibold text-brand-primary">
            {uploading ? "Uploading…" : "Drop an image or choose a file"}
          </span>
          <span className="text-[11px] text-brand-text-muted">{hint}</span>
        </label>
      )}
      <input
        id={id}
        ref={inputRef}
        type="file"
        accept="image/*"
        aria-labelledby={`${id}Label`}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onFile(file);
        }}
        disabled={uploading}
        className="sr-only"
      />
    </div>
  );
}

// A copy of the card clients see on the Pay page, so the admin can check a method before saving it.
function ClientPreview({ form }: { form: FormState }) {
  const isQr = form.type === "QRPh";
  const label = form.label.trim() || TYPE_META[form.type].name;
  return (
    <div
      className="flex flex-col gap-3.5 rounded-2xl border bg-white p-6 shadow-[0_8px_24px_-12px_rgba(26,35,126,0.25)] transition-colors duration-200"
      style={{ borderColor: (form.brandColor && form.logoUrl && methodTones(form.brandColor).border) || "var(--brand-border)" }}
    >
      <div className="flex items-center gap-2.5">
        <MethodMark type={form.type} logoUrl={form.logoUrl} brandColor={form.brandColor} />
        <div className="text-sm font-bold text-brand-primary">{label}</div>
      </div>
      {form.imageUrl ? (
        <img
          src={form.imageUrl}
          alt="QR code"
          className="h-40 w-40 self-center rounded-xl border border-brand-bg object-contain"
        />
      ) : isQr ? (
        <div className="flex h-40 w-40 items-center justify-center self-center rounded-xl border border-dashed border-brand-border text-center text-[11px] text-slate-500">
          QR code appears here
        </div>
      ) : null}
      {joinDetails(form) ? (
        <p
          className={`tabular-nums-money whitespace-pre-line text-[13px] leading-relaxed ${
            isQr ? "text-center text-[11px] text-slate-500" : "font-semibold text-brand-primary"
          }`}
        >
          {joinDetails(form)}
        </p>
      ) : (
        <p className="text-[13px] text-slate-500">Details appear here.</p>
      )}
    </div>
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: JSX.Element;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={`flex h-8 w-8 items-center justify-center rounded-lg text-brand-text-muted transition-colors hover:bg-brand-bg hover:text-brand-primary disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent ${FOCUS}`}
    >
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2}>
        {children}
      </svg>
    </button>
  );
}

export default function PaymentMethods() {
  const { token } = useAuth();
  const [methods, setMethods] = useState<PaymentMethod[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [uploading, setUploading] = useState<"imageUrl" | "logoUrl" | null>(null);
  const editorRef = useRef<HTMLElement | null>(null);

  async function load() {
    if (!token) return;
    try {
      const { items } = await fetchPaymentMethods(token);
      setMethods([...items].sort((a, b) => a.sortOrder - b.sortOrder));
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
      ...splitDetails(method.details),
      imageUrl: method.imageUrl ?? "",
      logoUrl: method.logoUrl ?? "",
      brandColor: method.brandColor ?? "",
    });
    setFormError(null);
    setConfirmDeleteId(null);
    // Below xl the editor sits under the list, so bring it into view.
    if (!window.matchMedia("(min-width: 1280px)").matches) {
      editorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function resetForm() {
    setForm(EMPTY_FORM);
    setFormError(null);
  }

  async function uploadImage(field: "imageUrl" | "logoUrl", file: File) {
    if (!token) return;
    if (!file.type.startsWith("image/")) {
      setFormError("Choose an image file, such as a PNG or JPG.");
      return;
    }
    setUploading(field);
    setFormError(null);
    try {
      const { uploadUrl, publicUrl } = await requestPaymentMethodUploadUrl(token, file.name, file.type);
      await uploadToPresignedUrl(uploadUrl, file, { acl: "public-read", contentType: file.type });
      // A new logo brings its own colour; keep the old one if this logo has none to give (e.g. all white).
      const brandColor = field === "logoUrl" ? await logoColorFromFile(file) : null;
      setForm((prev) => ({ ...prev, [field]: publicUrl, ...(brandColor ? { brandColor } : {}) }));
    } catch (err) {
      setFormError(getUploadErrorMessage(err, "image"));
    } finally {
      setUploading(null);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    if (!form.label.trim() || !form.accountName.trim()) {
      setFormError(`Add the name clients see and the ${TYPE_META[form.type].nameLabel.toLowerCase()} before saving.`);
      return;
    }
    // QRPh has the QR code and a check can be handed over in person, so only bank and e-wallet need a number.
    if ((form.type === "Bank" || form.type === "Ewallet") && !form.accountNumber.trim()) {
      setFormError(`Add the ${TYPE_META[form.type].numberLabel.toLowerCase()} before saving.`);
      return;
    }
    if (form.type === "QRPh" && !form.imageUrl) {
      setFormError("Upload the QR code clients will scan.");
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      const input = {
        type: form.type,
        label: form.label.trim(),
        details: joinDetails(form),
        imageUrl: form.type === "Check" ? null : form.imageUrl || null,
        logoUrl: form.logoUrl || null,
        brandColor: form.logoUrl && form.brandColor ? form.brandColor : null,
      };
      if (form.id) {
        await updatePaymentMethod(token, form.id, input);
      } else {
        // New methods go to the end of the list clients see.
        const last = methods?.reduce((max, m) => Math.max(max, m.sortOrder), -1) ?? -1;
        await createPaymentMethod(token, { ...input, sortOrder: last + 1 });
      }
      resetForm();
      await load();
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : "Failed to save payment method.");
    } finally {
      setSubmitting(false);
    }
  }

  async function move(index: number, direction: -1 | 1) {
    if (!token || !methods) return;
    const target = index + direction;
    if (target < 0 || target >= methods.length) return;

    const reordered = [...methods];
    [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
    withViewTransition(() => setMethods(reordered)); // the two cards glide past each other
    setBusyId(methods[index].id);
    setListError(null);
    try {
      // Renumber the whole list so ties from older data can't scramble the order.
      await Promise.all(
        reordered.map((method, i) =>
          method.sortOrder === i ? null : updatePaymentMethod(token, method.id, { sortOrder: i }),
        ),
      );
      await load();
    } catch (err) {
      setListError(err instanceof ApiClientError ? err.message : "Failed to reorder payment methods.");
      await load();
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(id: string) {
    if (!token) return;
    setBusyId(id);
    try {
      await deletePaymentMethod(token, id);
      if (form.id === id) resetForm();
      setConfirmDeleteId(null);
      await load();
    } catch (err) {
      setListError(err instanceof ApiClientError ? err.message : "Failed to delete payment method.");
    } finally {
      setBusyId(null);
    }
  }

  const meta = TYPE_META[form.type];
  const editing = methods?.find((m) => m.id === form.id) ?? null;

  return (
    <>
        <h1 className="text-xl font-bold text-brand-primary">Payment methods</h1>
        <p className="mt-1 max-w-[62ch] text-[13px] leading-relaxed text-brand-text-muted">
          Where clients send their payments. They see these on the billing site&apos;s Pay page, in this order.
        </p>

        <div className="mt-7 grid grid-cols-[minmax(0,1fr)] items-start gap-7 xl:grid-cols-[minmax(0,1fr)_400px]">
          {/* The list, in the order clients see it */}
          <section aria-labelledby="methodsHeading">
            <div className="mb-3 flex items-baseline justify-between gap-3">
              <h2 id="methodsHeading" className="text-[13px] font-bold text-brand-primary">
                Shown to clients
              </h2>
              {methods && methods.length > 0 ? (
                <span className="text-xs text-brand-text-muted">
                  {methods.length} {methods.length === 1 ? "method" : "methods"}
                </span>
              ) : null}
            </div>

            {listError ? (
              <p role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                {listError}
              </p>
            ) : null}

            {loading ? (
              <div className="space-y-2.5" aria-hidden="true">
                {[0, 1].map((i) => (
                  <div key={i} className="h-[88px] animate-pulse rounded-2xl border border-brand-border bg-white/70" />
                ))}
              </div>
            ) : methods && methods.length > 0 ? (
              <ol className="space-y-2.5">
                {methods.map((method, idx) => {
                  const selected = form.id === method.id;
                  const confirming = confirmDeleteId === method.id;
                  return (
                    <li
                      key={method.id}
                      style={{ viewTransitionName: `method-${method.id}` }}
                      className={`group flex flex-wrap items-start gap-x-4 gap-y-2 rounded-2xl sm:flex-nowrap border bg-white px-5 py-4 transition-[border-color,box-shadow] duration-200 ${
                        selected
                          ? "border-brand-primary shadow-[0_8px_24px_-14px_rgba(26,35,126,0.45)]"
                          : "border-brand-border hover:border-brand-primary/30"
                      }`}
                    >
                      <span className="tabular-nums-money mt-2 w-4 shrink-0 text-right text-xs font-bold text-slate-500">
                        {idx + 1}
                      </span>
                      <MethodMark type={method.type} logoUrl={method.logoUrl} brandColor={method.brandColor} size={40} />

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <p className="truncate text-sm font-bold text-brand-primary">{method.label}</p>
                          <span
                            className="rounded-full px-2 py-px text-[11px] font-bold"
                            style={{
                              backgroundColor: methodColors(method.type, method.brandColor).bg,
                              color: methodColors(method.type, method.brandColor).fg,
                            }}
                          >
                            {TYPE_META[method.type].name}
                          </span>
                        </div>
                        <p className="tabular-nums-money mt-1 whitespace-pre-line break-words text-[13px] leading-relaxed text-brand-text-muted">
                          {method.details}
                        </p>
                      </div>

                      {method.imageUrl ? (
                        <img
                          src={method.imageUrl}
                          alt={`${method.label} QR code`}
                          className="h-[60px] w-[60px] shrink-0 rounded-lg border border-brand-border bg-white object-contain p-1"
                        />
                      ) : null}

                      {/* Below sm the actions take their own row so the account details get the card's width. */}
                      <div className="flex w-full shrink-0 flex-col items-end gap-1.5 sm:w-auto">
                        {confirming ? (
                          <div className="flex items-center gap-1.5" role="group" aria-label={`Delete ${method.label}?`}>
                            <span className="text-xs font-semibold text-red-700">Delete?</span>
                            <button
                              type="button"
                              onClick={() => handleDelete(method.id)}
                              disabled={busyId === method.id}
                              className={`min-h-8 rounded-lg bg-red-600 px-3 text-xs font-bold text-white transition-colors hover:bg-red-500 disabled:opacity-60 ${FOCUS}`}
                            >
                              {busyId === method.id ? "Deleting…" : "Delete"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className={`min-h-8 rounded-lg px-2.5 text-xs font-semibold text-brand-text-muted transition-colors hover:bg-brand-bg ${FOCUS}`}
                            >
                              Keep
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-0.5">
                            <IconButton label="Move up" onClick={() => move(idx, -1)} disabled={idx === 0 || busyId !== null}>
                              <path d="M18 15l-6-6-6 6" />
                            </IconButton>
                            <IconButton
                              label="Move down"
                              onClick={() => move(idx, 1)}
                              disabled={idx === methods.length - 1 || busyId !== null}
                            >
                              <path d="M6 9l6 6 6-6" />
                            </IconButton>
                            <IconButton label={`Edit ${method.label}`} onClick={() => startEdit(method)}>
                              <path d="M12 20h9M16.5 3.5a2.12 2.12 0 013 3L7 19l-4 1 1-4 12.5-12.5z" />
                            </IconButton>
                            <IconButton label={`Delete ${method.label}`} onClick={() => setConfirmDeleteId(method.id)}>
                              <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
                            </IconButton>
                          </div>
                        )}
                        {selected ? <span className="text-[11px] font-semibold text-brand-secondary">Editing</span> : null}
                      </div>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <div className="rounded-2xl border border-dashed border-brand-primary/25 bg-white/60 px-6 py-10 text-center">
                <div className="flex justify-center gap-2">
                  {TYPE_ORDER.map((type) => (
                    <TypeIcon key={type} type={type} size={36} />
                  ))}
                </div>
                <p className="mt-4 text-sm font-bold text-brand-primary">No payment methods yet</p>
                <p className="mx-auto mt-1 max-w-[44ch] text-[13px] leading-relaxed text-brand-text-muted">
                  Until you add one, the Pay page tells clients to contact you for how to pay. Add a bank account, a QRPh
                  code or an e-wallet with the form.
                </p>
              </div>
            )}
          </section>

          {/* Editor with a live preview of the client's card */}
          <section
            ref={editorRef}
            aria-labelledby="editorHeading"
            className="scroll-mt-6 rounded-2xl border border-brand-border bg-white"
          >
            <div className="flex items-center justify-between gap-3 border-b border-brand-bg px-6 py-4">
              <h2 id="editorHeading" className="truncate text-sm font-bold text-brand-primary">
                {editing ? `Edit ${editing.label}` : "Add a payment method"}
              </h2>
              {form.id ? (
                <button
                  type="button"
                  onClick={resetForm}
                  className={`shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-brand-text-muted transition-colors hover:bg-brand-bg hover:text-brand-primary ${FOCUS}`}
                >
                  New instead
                </button>
              ) : null}
            </div>

            <form onSubmit={handleSubmit} className="space-y-5 px-6 py-5" noValidate>
              <fieldset>
                <legend className="text-xs font-semibold text-brand-text-muted">Type</legend>
                <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {TYPE_ORDER.map((type) => {
                    const active = form.type === type;
                    return (
                      <label
                        key={type}
                        className={`flex cursor-pointer flex-col items-center gap-1.5 rounded-xl border px-2 py-3 text-center transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-secondary ${
                          active
                            ? "border-brand-primary bg-brand-bg"
                            : "border-brand-border hover:border-brand-primary/30 hover:bg-brand-bg/60"
                        }`}
                      >
                        <input
                          type="radio"
                          name="type"
                          value={type}
                          checked={active}
                          onChange={() => setForm((prev) => ({ ...prev, type }))}
                          className="sr-only"
                        />
                        <TypeIcon type={type} size={30} />
                        <span
                          className={`text-[11px] font-bold ${active ? "text-brand-primary" : "text-brand-text-muted"}`}
                        >
                          {TYPE_META[type].name}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <div>
                <label className="block text-xs font-semibold text-brand-text-muted" htmlFor="label">
                  Name clients see
                </label>
                <input
                  id="label"
                  type="text"
                  value={form.label}
                  maxLength={80}
                  placeholder={meta.labelHint}
                  onChange={(event) => setForm((prev) => ({ ...prev, label: event.target.value }))}
                  className={FIELD}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-brand-text-muted" htmlFor="accountName">
                  {meta.nameLabel}
                </label>
                <input
                  id="accountName"
                  type="text"
                  value={form.accountName}
                  maxLength={120}
                  placeholder={meta.nameHint}
                  onChange={(event) => setForm((prev) => ({ ...prev, accountName: event.target.value }))}
                  className={FIELD}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-brand-text-muted" htmlFor="accountNumber">
                  {meta.numberLabel}
                  {form.type === "QRPh" || form.type === "Check" ? " (optional)" : ""}
                </label>
                <input
                  id="accountNumber"
                  type="text"
                  inputMode={form.type === "Ewallet" ? "tel" : "text"}
                  value={form.accountNumber}
                  maxLength={60}
                  placeholder={meta.numberHint}
                  onChange={(event) => setForm((prev) => ({ ...prev, accountNumber: event.target.value }))}
                  className={`${FIELD} tabular-nums-money`}
                />
              </div>

              <ImageField
                id="logo"
                label="Logo (optional)"
                hint="The bank's, e-wallet's or company's logo. Shown instead of the type icon."
                url={form.logoUrl}
                uploading={uploading === "logoUrl"}
                onFile={(file) => void uploadImage("logoUrl", file)}
                onRemove={() => setForm((prev) => ({ ...prev, logoUrl: "", brandColor: "" }))}
              />

              {form.logoUrl ? (
                <div className="-mt-2 flex items-center gap-3">
                  <label
                    htmlFor="brandColor"
                    className="relative h-8 w-8 shrink-0 cursor-pointer overflow-hidden rounded-lg border border-brand-border has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-secondary"
                    style={{ backgroundColor: form.brandColor || TYPE_META[form.type].bg }}
                  >
                    <input
                      id="brandColor"
                      type="color"
                      value={form.brandColor || "#1a237e"}
                      onChange={(event) => setForm((prev) => ({ ...prev, brandColor: event.target.value }))}
                      className="absolute inset-0 cursor-pointer opacity-0"
                      aria-describedby="brandColorHint"
                    />
                  </label>
                  <div className="min-w-0 text-xs">
                    <p className="font-semibold text-brand-primary">
                      Colour <span className="tabular-nums-money font-normal text-brand-text-muted">{form.brandColor || "type default"}</span>
                    </p>
                    <p id="brandColorHint" className="text-[11px] text-brand-text-muted">
                      {form.brandColor ? "Picked from the logo. Click the swatch to adjust." : "The logo has no clear colour. Click the swatch to pick one."}
                    </p>
                  </div>
                </div>
              ) : null}

              {form.type === "Check" ? null : (
              <ImageField
                id="qr"
                label={form.type === "QRPh" ? "QR code" : "QR code (optional)"}
                hint="The code clients scan to pay. Shown large on their card."
                url={form.imageUrl}
                uploading={uploading === "imageUrl"}
                onFile={(file) => void uploadImage("imageUrl", file)}
                onRemove={() => setForm((prev) => ({ ...prev, imageUrl: "" }))}
              />
              )}

              <div>
                <p className="text-xs font-semibold text-brand-text-muted">How clients will see it</p>
                <div className="mt-2 rounded-2xl bg-brand-bg p-4">
                  <ClientPreview form={form} />
                </div>
              </div>

              {formError ? (
                <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                  {formError}
                </p>
              ) : null}

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="submit"
                  disabled={submitting || uploading !== null}
                  className={`min-h-10 flex-1 rounded-lg bg-brand-primary px-4 text-sm font-bold text-white transition-colors hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS}`}
                >
                  {submitting ? "Saving…" : form.id ? "Save changes" : "Add payment method"}
                </button>
                {form.id ? (
                  <button
                    type="button"
                    onClick={resetForm}
                    className={`min-h-10 rounded-lg border border-brand-border px-4 text-sm font-semibold text-brand-text-muted transition-colors hover:bg-brand-bg ${FOCUS}`}
                  >
                    Cancel
                  </button>
                ) : null}
              </div>
            </form>
          </section>
        </div>
    </>
  );
}
