import { Link, useLocation } from "react-router";

const NAV_ITEMS = [
  {
    to: "/",
    label: "Overview",
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
        <rect x="3" y="3" width="7" height="9" rx="1" />
        <rect x="14" y="3" width="7" height="5" rx="1" />
        <rect x="14" y="12" width="7" height="9" rx="1" />
        <rect x="3" y="16" width="7" height="5" rx="1" />
      </svg>
    ),
  },
  {
    to: "/invoices",
    label: "Invoices",
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
        <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
        <path d="M14 2v6h6M9 13h6M9 17h6" />
      </svg>
    ),
  },
  {
    to: "/payment-methods",
    label: "Payment methods",
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
        <rect x="2" y="6" width="20" height="14" rx="2" />
        <path d="M2 10h20" />
      </svg>
    ),
  },
];

export function Sidebar() {
  const location = useLocation();

  return (
    <nav className="flex w-[220px] shrink-0 flex-col border-r border-brand-border bg-white py-5">
      <div className="flex items-center gap-2.5 px-5 pb-6">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-primary text-sm font-bold text-white">
          IF
        </div>
        <div>
          <div className="text-[13px] font-bold leading-tight text-brand-primary">ICP-FNET</div>
          <div className="text-[10px] text-slate-400">Billing</div>
        </div>
      </div>

      <div className="flex flex-col gap-0.5 px-3">
        {NAV_ITEMS.map((item) => {
          const active = location.pathname === item.to;
          return (
            <Link
              key={item.to}
              to={item.to}
              className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-[13px] font-semibold transition-colors ${
                active ? "bg-brand-primary/10 text-brand-primary" : "text-brand-text-muted hover:bg-slate-50"
              }`}
            >
              {item.icon}
              {item.label}
            </Link>
          );
        })}
      </div>

      <div className="flex-1" />

      <div className="px-5 text-[11px] leading-relaxed text-slate-400">
        Excelcrete Redimix
        <br />
        client account
      </div>
    </nav>
  );
}
