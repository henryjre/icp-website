import { Link } from "react-router";
import { SECONDARY_BUTTON } from "../components/ui";

export default function NotFound() {
  return (
    <div className="anim-enter flex flex-col items-start gap-3 py-10">
      <h1 className="text-xl font-bold text-brand-primary">This page doesn&apos;t exist</h1>
      <p className="max-w-[52ch] text-[13px] leading-relaxed text-brand-text-muted">
        The address may be mistyped, or the page has moved. Your balance, invoices and payment details are all reachable
        from the menu.
      </p>
      <Link to="/" className={`${SECONDARY_BUTTON} mt-2`}>
        Go to the overview
      </Link>
    </div>
  );
}
