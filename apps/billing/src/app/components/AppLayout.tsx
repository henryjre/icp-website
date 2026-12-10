import { useEffect } from "react";
import { Outlet, useLocation } from "react-router";
import { NAV_ITEMS, Sidebar } from "./Sidebar";

/** Every signed-in page: the navigation, then the page in one readable column. */
export function AppLayout() {
  const { pathname } = useLocation();

  // The tab says which page is open, so several billing tabs can be told apart.
  useEffect(() => {
    const page = NAV_ITEMS.find((item) => item.to === pathname)?.label ?? "Page not found";
    document.title = `${page} | ICP-FNET Billing`;
  }, [pathname]);

  return (
    <div className="min-h-dvh bg-brand-bg lg:flex">
      <a
        href="#content"
        className="sr-only z-[60] rounded-lg bg-brand-primary px-4 py-2.5 text-sm font-semibold text-white focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:outline-none focus:ring-2 focus:ring-brand-gold"
      >
        Skip to content
      </a>
      <Sidebar />
      <main id="content" tabIndex={-1} className="min-w-0 flex-1 focus:outline-none">
        <div className="mx-auto w-full max-w-[880px] px-4 py-6 sm:px-8 lg:py-9">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
