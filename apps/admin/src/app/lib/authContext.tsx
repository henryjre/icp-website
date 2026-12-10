// Superadmin auth context.
//
// Deliberately simpler than apps/web's auth store (src/app/lib/auth/store.ts):
// this system has a single superadmin, a single short-lived (12h) JWT with
// no refresh token, and the dashboard is used infrequently. So:
//
//   - the token lives in sessionStorage (cleared when the tab closes),
//     NOT localStorage (which would persist indefinitely on a shared or
//     unattended machine — too risky for a credential that controls
//     billing data and a production kill switch);
//   - there is no refresh-token rotation; when the token expires, the
//     next API call that gets a 401 should just redirect back to /login.
//
// Do not extend this with roles/permissions — there is exactly one
// superadmin concept in this system.

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { ApiClientError, SESSION_EXPIRED_EVENT, login as loginRequest } from "./api";

const TOKEN_STORAGE_KEY = "icp_admin_token";

function readStoredToken(): string | null {
  try {
    return window.sessionStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    // sessionStorage can throw in some private-browsing contexts; treat
    // that the same as "no token".
    return null;
  }
}

function writeStoredToken(token: string): void {
  try {
    window.sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    // Best effort — if storage is unavailable, the token still lives in
    // memory for the rest of this tab's session via React state.
  }
}

function clearStoredToken(): void {
  try {
    window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Ignore.
  }
}

interface AuthContextValue {
  token: string | null;
  /** True when the last session ended because the server rejected the token, not because of Sign out. */
  expired: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(() => readStoredToken());

  const [expired, setExpired] = useState(false);

  const login = useCallback(async (email: string, password: string) => {
    const { token: newToken } = await loginRequest(email, password);
    writeStoredToken(newToken);
    setExpired(false);
    setToken(newToken);
  }, []);

  const logout = useCallback(() => {
    clearStoredToken();
    setExpired(false);
    setToken(null);
  }, []);

  // A rejected token ends the session wherever it's noticed; RequireAuth then sends the admin to sign in.
  useEffect(() => {
    function onExpired() {
      clearStoredToken();
      setExpired(true);
      setToken(null);
    }
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, []);

  const value = useMemo<AuthContextValue>(() => ({ token, expired, login, logout }), [token, expired, login, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}

export { ApiClientError };

/**
 * Route guard: renders its children when a superadmin token is present,
 * otherwise redirects to /login. Wrap any page that requires auth with
 * this component.
 */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { token, expired } = useAuth();
  const location = useLocation();

  if (!token) {
    return <Navigate to="/login" state={{ from: location, expired }} replace />;
  }

  return <>{children}</>;
}
