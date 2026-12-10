import { useEffect, useState, type FormEvent } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router";
import { ApiClientError, getSession, signIn } from "../lib/api";
import { FIELD, FOCUS, PAY_BUTTON } from "../components/ui";

// Passwords belong to the main site's accounts, so resetting one happens there.
const RESET_URL = `${import.meta.env.VITE_PUBLIC_SITE_URL ?? "https://icpfnetengineering.com"}/forgot-password`;

// Only same-site paths: a `next` pointing anywhere else would make this page an open redirect.
function safeNext(value: string | null): string {
  return value && value.startsWith("/") && !value.startsWith("//") ? value : "/";
}

export default function Login() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const expired = params.get("expired") === "1";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    document.title = "Sign in | ICP-FNET Billing";
  }, []);

  if (getSession()) return <Navigate to={next} replace />;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await signIn(email, password);
      navigate(next, { replace: true });
    } catch (err) {
      // Deliberately generic: the server doesn't say whether the email or the password was wrong.
      if (err instanceof ApiClientError && err.status === 401) setError("That email and password don't match an account.");
      else if (err instanceof ApiClientError && err.status === 403) setError(err.message);
      else if (err instanceof ApiClientError && err.status === 429) setError("Too many sign-in attempts. Please wait a few minutes and try again.");
      else setError("Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-brand-bg px-4 py-10">
      <div className="anim-enter w-full max-w-sm">
        <div className="rounded-2xl border border-brand-border bg-white p-7 sm:p-8">
          <img src="/logo-icp-mark.webp" alt="ICP-FNET Engineering" className="h-12 w-auto" />
          <h1 className="mt-6 text-xl font-bold text-brand-primary">Sign in to billing</h1>
          <p className="mt-1 text-[13px] leading-relaxed text-brand-text-muted">
            See your balance, download invoices and tell us about payments. Use your ICP-FNET Engineering admin account.
          </p>

          {expired ? (
            <p role="status" className="mt-5 rounded-lg border border-status-warn-line bg-status-warn-bg px-3 py-2.5 text-[13px] text-status-warn">
              You were signed out after a while away. Sign in again to pick up where you left off.
            </p>
          ) : null}

          <form className="mt-6 flex flex-col gap-4" onSubmit={handleSubmit}>
            <label className="block text-[13px] font-semibold text-brand-primary">
              Email
              <input
                name="email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className={FIELD}
              />
            </label>

            <label className="block text-[13px] font-semibold text-brand-primary">
              Password
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className={FIELD}
              />
            </label>

            {error ? (
              <p role="alert" className="rounded-lg border border-status-bad-line bg-status-bad-bg px-3 py-2.5 text-[13px] text-status-bad">
                {error}
              </p>
            ) : null}

            <button type="submit" disabled={submitting} className={`${PAY_BUTTON} mt-1 w-full`}>
              {submitting ? "Signing in…" : "Sign in"}
            </button>
          </form>
        </div>
        <p className="mt-4 text-center text-xs text-brand-text-muted">
          Forgot your password?{" "}
          <a
            href={RESET_URL}
            className={`inline-flex min-h-6 items-center rounded font-semibold text-brand-primary underline decoration-brand-primary/30 underline-offset-2 hover:decoration-brand-primary ${FOCUS}`}
          >
            Reset it on the ICP-FNET site
          </a>
        </p>
      </div>
    </main>
  );
}
