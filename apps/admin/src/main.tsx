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
import "./styles/index.css";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route
            path="/"
            element={
              <RequireAuth>
                <Overview />
              </RequireAuth>
            }
          />
          <Route
            path="/payment-methods"
            element={
              <RequireAuth>
                <PaymentMethods />
              </RequireAuth>
            }
          />
          <Route
            path="/subscription"
            element={
              <RequireAuth>
                <Subscription />
              </RequireAuth>
            }
          />
          <Route
            path="/invoices"
            element={
              <RequireAuth>
                <Invoices />
              </RequireAuth>
            }
          />
          <Route
            path="/audit-log"
            element={
              <RequireAuth>
                <AuditLog />
              </RequireAuth>
            }
          />
          <Route
            path="/site-access"
            element={
              <RequireAuth>
                <SiteAccess />
              </RequireAuth>
            }
          />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
