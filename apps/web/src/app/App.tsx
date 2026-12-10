import { RouterProvider } from "react-router";
import { router } from "./routes";
import { Toaster } from "./components/Toast";

export default function App() {
  return (
    <>
      {/* Set VITE_DEMO="true" only in the demo server's .env; production builds never show this. */}
      {import.meta.env.VITE_DEMO === "true" && (
        // Watermark above everything (dialogs included) but click-through, so it never blocks the app.
        <div className="pointer-events-none fixed inset-0 z-[9999] grid select-none place-items-center overflow-hidden">
          <span aria-hidden className="-rotate-30 text-[clamp(7rem,28vw,22rem)] font-black tracking-widest text-[#8a8f9c] opacity-[0.16]">
            DEMO
          </span>
          <span className="sr-only">Demo website for preview only. Data here is not the live ICP site.</span>
        </div>
      )}
      <RouterProvider router={router} />
      <Toaster />
    </>
  );
}
