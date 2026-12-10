import { flushSync } from "react-dom";

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Applies a state update inside a view transition so elements with a view-transition-name glide to their new
 * place (e.g. a reordered list). Falls back to a plain update where the API is missing or motion is reduced.
 */
export function withViewTransition(update: () => void): void {
  if (!document.startViewTransition || reducedMotion()) {
    update();
    return;
  }
  document.startViewTransition(() => flushSync(update));
}
