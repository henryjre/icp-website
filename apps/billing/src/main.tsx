import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router";
import Overview from "./app/pages/Overview";
import Invoices from "./app/pages/Invoices";
import Pay from "./app/pages/Pay";
import "./styles/index.css";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Overview />} />
        <Route path="/invoices" element={<Invoices />} />
        <Route path="/pay" element={<Pay />} />
      </Routes>
    </BrowserRouter>
  </React.StrictMode>,
);
