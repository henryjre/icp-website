import { RouterProvider } from "react-router";
import { router } from "./routes";
import { Toaster } from "./components/Toast";

export default function App() {
  return (
    <>
      {/* Set VITE_DEMO="true" only in the demo server's .env; production builds never show this. */}
      {import.meta.env.VITE_DEMO === "true" && (
        <p className="bg-brand-gold px-4 py-2 text-center text-sm font-semibold text-black">
          Demo website for preview only. Data here is not the live ICP site and may be reset at any time.
        </p>
      )}
      <RouterProvider router={router} />
      <Toaster />
    </>
  );
}
