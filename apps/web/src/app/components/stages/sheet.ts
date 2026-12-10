import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";

// Sheet motion: enter decelerates and settles; exit is shorter and accelerates away.
export const ENTER_EASE: [number, number, number, number] = [0.32, 0.72, 0, 1];
export const EXIT_EASE: [number, number, number, number] = [0.4, 0, 1, 1];

const FOCUSABLE = "button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])";

export function useMedia(query: string) {
  const [match, setMatch] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const update = () => setMatch(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, [query]);
  return match;
}

// Modal sheet behavior while open: locks page scroll, Escape closes, Tab stays inside, focus returns to the opener.
// Keys are ignored while focus is in a dialog stacked on top (portaled outside the panel), so Escape closes only that one.
export function useSheetDialog(open: boolean, panelRef: RefObject<HTMLElement | null>, initialFocusRef: RefObject<HTMLElement | null>, onClose: () => void) {
  // The parent passes a new function each render; keep the latest without re-running the open effect.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      const panel = panelRef.current;
      const active = document.activeElement;
      if (!panel || (active && active !== document.body && !panel.contains(active))) return;
      if (e.key === "Escape") return onCloseRef.current();
      if (e.key !== "Tab") return;
      const f = panel.querySelectorAll<HTMLElement>(FOCUSABLE);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    requestAnimationFrame(() => initialFocusRef.current?.focus());
    return () => {
      document.body.style.overflow = "";
      document.removeEventListener("keydown", onKey);
      opener?.focus?.();
    };
  }, [open, panelRef, initialFocusRef]);
}
