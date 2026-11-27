import { useRef } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ChevronLeft } from "lucide-react";
import { ENTER_EASE, EXIT_EASE, useSheetDialog } from "./sheet";

interface Props {
  open: boolean;
  title: string;
  meta: string;
  badge?: ReactNode;
  children: ReactNode;
  onClose: () => void;
}

// One stage full-screen on phones, opened from the stage dock. Slides in from the right like the summary sheet.
// z-[150]: above the page and the floating menu (90), below confirm modals (200) and the photo viewer (999).
export function StageSheet({ open, title, meta, badge, children, onClose }: Props) {
  const reduceMotion = useReducedMotion();
  const panelRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  useSheetDialog(open, panelRef, backRef, onClose);

  const motionProps = reduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1, transition: { duration: 0.12 } }, exit: { opacity: 0, transition: { duration: 0.1 } } }
    : { initial: { x: "100%" }, animate: { x: 0, transition: { duration: 0.42, ease: ENTER_EASE } }, exit: { x: "100%", transition: { duration: 0.26, ease: EXIT_EASE } } };

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="stage-sheet"
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="stage-sheet-title"
          {...motionProps}
          className="fixed inset-0 z-[150] flex flex-col bg-white text-brand-primary"
        >
          <header className="flex items-center gap-2 border-b border-brand-border/40 bg-white px-2 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
            <button
              ref={backRef}
              type="button"
              onClick={onClose}
              aria-label="Back to element"
              className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-brand-primary transition-colors hover:bg-[#f5f7fc] cursor-pointer focus-visible:outline-2 focus-visible:outline-brand-primary"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden />
            </button>
            <div className="min-w-0 flex-1">
              <h3 id="stage-sheet-title" className="truncate text-base font-bold">{title}</h3>
              <p className="truncate text-[12.5px] text-brand-muted">{meta}</p>
            </div>
            {badge && <div className="shrink-0 pr-2">{badge}</div>}
          </header>
          <div className="flex-1 overflow-y-auto pb-[env(safe-area-inset-bottom)]">{children}</div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
