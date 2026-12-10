import { useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate, type Location } from "react-router";
import { useAuth } from "../lib/authContext";
import { ApiClientError } from "../lib/api";
import { FIELD, PRIMARY_BUTTON } from "../components/ui";

const GENERIC_ERROR_MESSAGE = "Invalid email or password.";

export default function Login() {
  const { token, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as { from?: Location; expired?: boolean } | null;
  const redirectTo = state?.from ? `${state.from.pathname}${state.from.search}` : "/";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Already signed in: don't show the form again.
  if (token) return <Navigate to={redirectTo} replace />;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      await login(email, password);
      navigate(redirectTo, { replace: true });
    } catch (err) {
      // Deliberately generic: the backend doesn't say whether the email or the password was wrong.
      if (err instanceof ApiClientError && err.status === 401) setError(GENERIC_ERROR_MESSAGE);
      else if (err instanceof ApiClientError && err.status === 429) setError("Too many sign-in attempts. Try again later.");
      else setError("Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-brand-bg px-4 py-10">
      <div className="anim-enter w-full max-w-sm rounded-2xl border border-brand-border bg-white p-7 sm:p-8">
        <img src="/logo-icp-mark.webp" alt="ICP-FNET Engineering" className="h-12 w-auto" />
        <h1 className="mt-5 text-xl font-bold text-brand-primary">Billing admin</h1>
        <p className="mt-1 text-[13px] text-brand-text-muted">Sign in with the superadmin account for ICP-FNET Engineering.</p>

        {state?.expired ? (
          <p role="status" className="mt-5 rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2.5 text-[13px] text-amber-950">
            Your session ended. Sign in again to pick up where you left off.
          </p>
        ) : null}

        <form className="mt-6 space-y-4" onSubmit={handleSubmit}>
          <label className="block text-xs font-semibold text-brand-primary">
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

          <label className="block text-xs font-semibold text-brand-primary">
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
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              {error}
            </p>
          ) : null}

          <button type="submit" disabled={submitting} className={`${PRIMARY_BUTTON} w-full`}>
            {submitting ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </div>
    </div>
  );
}
