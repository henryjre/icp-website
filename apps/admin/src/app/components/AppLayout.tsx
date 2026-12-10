import { Outlet } from "react-router";
import { Sidebar } from "./Sidebar";

/** Every signed-in page: the navigation, then the page in a column capped for wide screens. */
export function AppLayout() {
  return (
    <div className="min-h-dvh bg-brand-bg lg:flex">
      <Sidebar />
      <main className="min-w-0 flex-1">
        <div className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6 lg:px-9 lg:py-8">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
