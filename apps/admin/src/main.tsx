import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router";
import { AuthProvider, RequireAuth } from "./app/lib/authContext";
import Login from "./app/pages/Login";
import Overview from "./app/pages/Overview";
import PaymentMethods from "./app/pages/PaymentMethods";
import Subscription from "./app/pages/Subscription";
import Invoices from "./app/pages/Invoices";
import AuditLog from "./app/pages/AuditLog";
import SiteAccess from "./app/pages/SiteAccess";
import NotFound from "./app/pages/NotFound";
import { AppLayout } from "./app/components/AppLayout";
import "./styles/index.css";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route
            element={
              <RequireAuth>
                <AppLayout />
              </RequireAuth>
            }
          >
            <Route index element={<Overview />} />
            <Route path="payment-methods" element={<PaymentMethods />} />
            <Route path="subscription" element={<Subscription />} />
            <Route path="invoices" element={<Invoices />} />
            <Route path="audit-log" element={<AuditLog />} />
            <Route path="site-access" element={<SiteAccess />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
