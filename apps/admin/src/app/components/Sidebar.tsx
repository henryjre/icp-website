import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { withViewTransition } from "../lib/motion";
import { FOCUS, useFocusTrap } from "./ui";
import { useAuth } from "../lib/authContext";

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
    to: "/payment-methods",
    label: "Payment methods",
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
        <rect x="2" y="6" width="20" height="14" rx="2" />
        <path d="M2 10h20" />
      </svg>
    ),
  },
  {
    to: "/subscription",
    label: "Subscription",
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
        <path d="M12 2v20M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6" />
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
    to: "/audit-log",
    label: "Audit log",
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
        <path d="M12 8v4l3 3" />
        <circle cx="12" cy="12" r="9" />
      </svg>
    ),
  },
];

// BrowserRouter ignores Link's viewTransition prop (data routers only), so plain left clicks are wrapped here;
// modified clicks (new tab, etc.) keep the browser's behaviour.
function useTransitionNavigate() {
  const navigate = useNavigate();
  return (to: string) => (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    withViewTransition(() => navigate(to));
  };
}

function Brand() {
  return (
    <div className="flex items-center gap-3">
      {/* The ICP mark keeps its own colours on a white tile; a white silhouette would fill in the fnet box. */}
      <span className="flex h-9 items-center rounded-lg bg-white px-1.5">
        <img src="/logo-icp-mark.webp" alt="ICP-FNET Engineering" className="h-7 w-auto" />
      </span>
      <div className="border-l border-white/20 pl-3 text-[13px] font-bold text-white">Billing admin</div>
    </div>
  );
}

/** The links themselves, shared by the desktop rail and the mobile drawer. `pill` names the active highlight for the
 * route view transition; only the rail sets it, so two elements never share the name. */
function NavLinks({ pill }: { pill: boolean }) {
  const location = useLocation();
  const { logout } = useAuth();
  const go = useTransitionNavigate();
  const siteActive = location.pathname === "/site-access";

  return (
    <>
      <div className="flex flex-col gap-0.5 px-3">
        {NAV_ITEMS.map((item) => {
          const active = location.pathname === item.to;
          return (
            <Link
              key={item.to}
              to={item.to}
              onClick={go(item.to)}
              aria-current={active ? "page" : undefined}
              className={`relative flex min-h-11 items-center gap-2.5 rounded-lg px-3 text-[13px] font-semibold transition-colors ${FOCUS} focus-visible:ring-offset-brand-primary ${
                active ? "text-white" : "text-indigo-200 hover:bg-white/[0.07] hover:text-white"
              }`}
            >
              {active ? (
                <span
                  aria-hidden="true"
                  className="absolute inset-0 rounded-lg bg-brand-secondary/20"
                  style={pill ? { viewTransitionName: "nav-active" } : undefined}
                />
              ) : null}
              <span aria-hidden="true" className="relative">
                {item.icon}
              </span>
              <span className="relative">{item.label}</span>
            </Link>
          );
        })}
      </div>

      <div className="flex-1" />

      <div className="mx-3 flex flex-col gap-0.5 border-t border-white/10 pt-3">
        <Link
          to="/site-access"
          onClick={go("/site-access")}
          aria-current={siteActive ? "page" : undefined}
          className={`flex min-h-11 items-center gap-2.5 rounded-lg px-3 text-[13px] font-semibold transition-colors ${FOCUS} focus-visible:ring-offset-brand-primary ${
            siteActive ? "bg-rose-500/[0.16] text-rose-100" : "text-rose-200 hover:bg-rose-500/[0.14]"
          }`}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path d="M12 9v4M12 17h.01M10.3 3.9L2.5 17a1 1 0 00.9 1.5h17.2a1 1 0 00.9-1.5L13.7 3.9a1 1 0 00-1.7 0z" />
          </svg>
          Site access
        </Link>
        <button
          type="button"
          onClick={logout}
          className={`flex min-h-11 items-center gap-2.5 rounded-lg px-3 text-left text-[13px] font-semibold text-indigo-200 transition-colors hover:bg-white/[0.07] hover:text-white ${FOCUS} focus-visible:ring-offset-brand-primary`}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9" />
          </svg>
          Sign out
        </button>
      </div>
    </>
  );
}

/** Stays mounted while `closing` so the slide-out can play; calls `onClosed` when it has finished. */
function MobileDrawer({ closing, onClose, onClosed }: { closing: boolean; onClose: () => void; onClosed: () => void }) {
  const panelRef = useRef<HTMLElement>(null);
  useFocusTrap(panelRef, onClose);
  return (
    <div className="fixed inset-0 z-50 lg:hidden">
      {/* The scrim is a sibling, not the parent, so its fade doesn't also fade the sliding panel. */}
      <div className={`${closing ? "anim-backdrop-out" : "anim-backdrop"} absolute inset-0 bg-brand-primary/40`} onClick={onClose} aria-hidden="true" />
      <nav
        ref={panelRef}
        id="mobile-nav"
        aria-label="Main"
        onAnimationEnd={(e) => closing && e.target === e.currentTarget && onClosed()}
        className={`${closing ? "anim-drawer-out" : "anim-drawer"} relative flex h-full w-[min(280px,85vw)] flex-col bg-brand-primary pb-4 shadow-[8px_0_32px_-12px_rgba(13,27,107,0.6)]`}
      >
        {/* Same row as the top bar, so the close button sits exactly where the menu button was. */}
        <div className="mb-3 flex items-center gap-2 px-4 py-2">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className={`flex h-11 w-11 items-center justify-center rounded-lg text-indigo-200 hover:bg-white/[0.07] hover:text-white ${FOCUS} focus-visible:ring-offset-brand-primary`}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
          <Brand />
        </div>
        <NavLinks pill={false} />
      </nav>
    </div>
  );
}

export function Sidebar() {
  const location = useLocation();
  const [menu, setMenu] = useState<"closed" | "open" | "closing">("closed");
  const closeMenu = () => setMenu((m) => (m === "open" ? "closing" : m));

  // Navigating from the drawer closes it.
  useEffect(closeMenu, [location.pathname]);

  const current = [...NAV_ITEMS, { to: "/site-access", label: "Site access" }].find((item) => item.to === location.pathname);

  return (
    <>
      {/* Below lg: a top bar with the page name and a menu button. */}
      <header className="sticky top-0 z-40 flex items-center gap-2 bg-brand-primary px-4 py-2 lg:hidden">
          <button
            type="button"
            onClick={() => setMenu("open")}
            aria-expanded={menu === "open"}
            aria-controls="mobile-nav"
            aria-label="Open menu"
            className={`flex h-11 w-11 items-center justify-center rounded-lg text-white hover:bg-white/[0.07] ${FOCUS} focus-visible:ring-offset-brand-primary`}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>
          <Brand />
          {current ? <span className="ml-auto truncate text-[13px] font-semibold text-indigo-200">{current.label}</span> : null}
      </header>
      {menu !== "closed" ? <MobileDrawer closing={menu === "closing"} onClose={closeMenu} onClosed={() => setMenu("closed")} /> : null}

      {/* lg and up: a rail that stays on screen while the page scrolls. */}
      <nav aria-label="Main" className="sticky top-0 hidden h-dvh w-[220px] shrink-0 flex-col overflow-y-auto bg-brand-primary py-5 lg:flex">
        <div className="px-5 pb-6">
          <Brand />
        </div>
        <NavLinks pill />
      </nav>
    </>
  );
}
