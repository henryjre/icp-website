import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { getSession, signOut } from "../lib/api";
import { withViewTransition } from "../lib/motion";
import { FOCUS, useFocusTrap } from "./ui";

export const NAV_ITEMS = [
  {
    to: "/",
    label: "Overview",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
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
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
        <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
        <path d="M14 2v6h6M9 13h6M9 17h6" />
      </svg>
    ),
  },
  {
    to: "/pay",
    label: "Pay",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
        <rect x="2" y="6" width="20" height="14" rx="2" />
        <path d="M2 10h20" />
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
    <Link to="/" className={`flex items-center gap-3 rounded-lg ${FOCUS}`} aria-label="ICP-FNET Engineering billing, overview">
      <img src="/logo-icp-mark.webp" alt="" className="h-9 w-auto" />
      <span className="border-l border-brand-border pl-3 text-[13px] font-bold text-brand-primary">Billing</span>
    </Link>
  );
}

/** The links, shared by the desktop rail and the phone drawer. `pill` names the active highlight for the route view
 * transition; only the rail sets it, so two elements never share the name. */
function NavLinks({ pill }: { pill: boolean }) {
  const location = useLocation();
  const go = useTransitionNavigate();
  const email = getSession()?.email;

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
              className={`relative flex min-h-11 items-center gap-3 rounded-lg px-3 text-[13px] font-semibold transition-colors ${FOCUS} ${
                active ? "text-brand-primary" : "text-brand-text-muted hover:bg-brand-bg hover:text-brand-primary"
              }`}
            >
              {active ? (
                <span
                  aria-hidden="true"
                  className="absolute inset-0 rounded-lg bg-brand-primary/[0.08]"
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

      <div className="mx-3 flex flex-col gap-1 border-t border-brand-border px-3 pt-4">
        {email ? (
          <span className="truncate text-xs text-brand-text-muted" title={email}>
            Signed in as <span className="font-semibold text-brand-primary">{email}</span>
          </span>
        ) : null}
        <button
          type="button"
          onClick={signOut}
          className={`-mx-3 flex min-h-11 items-center gap-3 rounded-lg px-3 text-left text-[13px] font-semibold text-brand-text-muted transition-colors hover:bg-brand-bg hover:text-brand-primary ${FOCUS}`}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9" />
          </svg>
          Sign out
        </button>
      </div>
    </>
  );
}

const MENU_BUTTON = `flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-brand-primary hover:bg-brand-bg ${FOCUS}`;

/** Stays mounted while `closing` so the slide-out can play; calls `onClosed` when it has finished. */
function MobileDrawer({ closing, onClose, onClosed }: { closing: boolean; onClose: () => void; onClosed: () => void }) {
  const panelRef = useRef<HTMLElement>(null);
  // The trap only holds keyboard focus; inert also keeps a screen reader's cursor out of the page behind.
  // Declared before the trap so its cleanup runs first: the menu button must be focusable again when the trap returns focus.
  useEffect(() => {
    const behind = [...document.querySelectorAll<HTMLElement>("#content, [data-top-bar]")];
    behind.forEach((el) => (el.inert = true));
    return () => behind.forEach((el) => (el.inert = false));
  }, []);
  useFocusTrap(panelRef, onClose);
  return (
    <div className="fixed inset-0 z-50 lg:hidden">
      {/* The scrim is a sibling, not the parent, so its fade doesn't also fade the sliding panel. */}
      <div className={`${closing ? "anim-backdrop-out" : "anim-backdrop"} absolute inset-0 bg-brand-primary/30`} onClick={onClose} aria-hidden="true" />
      <nav
        ref={panelRef}
        id="mobile-nav"
        aria-label="Main"
        onAnimationEnd={(e) => closing && e.target === e.currentTarget && onClosed()}
        className={`${closing ? "anim-drawer-out" : "anim-drawer"} relative flex h-full w-[min(280px,85vw)] flex-col bg-white pb-5 shadow-[8px_0_32px_-12px_rgba(26,35,126,0.35)]`}
      >
        {/* Same row as the top bar, so the close button sits exactly where the menu button was. */}
        <div className="mb-3 flex items-center gap-2 px-4 py-2">
          <button type="button" onClick={onClose} aria-label="Close menu" className={MENU_BUTTON}>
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

  const current = NAV_ITEMS.find((item) => item.to === location.pathname);

  return (
    <>
      {/* Below lg: a top bar with the menu button, the logo and the page name. */}
      <header data-top-bar className="sticky top-0 z-40 flex items-center gap-2 border-b border-brand-border bg-white/95 px-4 py-2 backdrop-blur lg:hidden">
        <button
          type="button"
          onClick={() => setMenu("open")}
          aria-expanded={menu === "open"}
          aria-controls="mobile-nav"
          aria-label="Open menu"
          className={MENU_BUTTON}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
        </button>
        <Brand />
        {current ? <span className="ml-auto truncate text-[13px] font-semibold text-brand-text-muted">{current.label}</span> : null}
      </header>
      {menu !== "closed" ? <MobileDrawer closing={menu === "closing"} onClose={closeMenu} onClosed={() => setMenu("closed")} /> : null}

      {/* lg and up: a rail that stays on screen while the page scrolls. */}
      <nav aria-label="Main" className="sticky top-0 hidden h-dvh w-[230px] shrink-0 flex-col overflow-y-auto border-r border-brand-border bg-white py-5 lg:flex">
        <div className="px-6 pb-7">
          <Brand />
        </div>
        <NavLinks pill />
      </nav>
    </>
  );
}
