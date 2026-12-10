import React from "react";
import ReactDOM from "react-dom/client";
import type { ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router";
import Overview from "./app/pages/Overview";
import Invoices from "./app/pages/Invoices";
import Pay from "./app/pages/Pay";
import Login from "./app/pages/Login";
import NotFound from "./app/pages/NotFound";
import { AppLayout } from "./app/components/AppLayout";
import { getSession } from "./app/lib/api";
import "./styles/index.css";

// Signed out: sign in first, then come back to the page that was asked for.
function RequireSession({ children }: { children: ReactNode }) {
  const { pathname, search } = useLocation();
  if (getSession()) return <>{children}</>;
  const next = `${pathname}${search}`;
  return <Navigate to={next === "/" ? "/login" : `/login?next=${encodeURIComponent(next)}`} replace />;
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route
          element={
            <RequireSession>
              <AppLayout />
            </RequireSession>
          }
        >
          <Route index element={<Overview />} />
          <Route path="invoices" element={<Invoices />} />
          <Route path="pay" element={<Pay />} />
          {/* Payment methods became part of Pay; old links and bookmarks land there. */}
          <Route path="payment-methods" element={<Navigate to="/pay" replace />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </BrowserRouter>
  </React.StrictMode>,
);
