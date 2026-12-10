// A full-screen viewer for the receipt the client is about to send.
// shortcut: ported from apps/web/src/app/components/DocumentViewer.tsx without motion/react, lucide-react or the
// main site's API client (billing has none of them); motion is CSS. Keep the two in step when either changes.
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useFocusTrap } from "./ui";

const MIN_SCALE = 1;
const MAX_SCALE = 5;
const DOUBLE_TAP_SCALE = 2.5;

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  return kb < 1024 ? `${Math.round(kb)} KB` : `${(kb / 1024).toFixed(2)} MB`;
}

function Icon({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const ICONS = {
  close: "M18 6 6 18M6 6l12 12",
  external: "M15 3h6v6M10 14 21 3M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6",
  minus: "M5 12h14",
  plus: "M12 5v14M5 12h14",
  reset: "M3 12a9 9 0 109-9 9.75 9.75 0 00-6.74 2.74L3 8M3 3v5h5",
  rotate: "M21 12a9 9 0 11-9-9c2.52 0 4.93 1 6.74 2.74L21 8M21 3v5h-5",
  info: "M12 22a10 10 0 100-20 10 10 0 000 20zM12 16v-4M12 8h.01",
  image: "M19 3H5a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2V5a2 2 0 00-2-2zM8.5 10a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM21 15l-5-5L5 21",
  file: "M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8zM14 2v6h6M16 13H8M16 17H8",
};

const PILL_BUTTON =
  "flex h-10 w-10 items-center justify-center rounded-full text-white/90 transition-colors hover:bg-white/15 active:scale-95 disabled:cursor-not-allowed disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary";

function IconButton({ label, onClick, disabled, active, children }: { label: string; onClick: () => void; disabled?: boolean; active?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      aria-label={label}
      title={label}
      aria-pressed={active}
      disabled={disabled}
      className={`${PILL_BUTTON} ${active ? "bg-white/20 text-white" : ""}`}
    >
      {children}
    </button>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="shrink-0 text-white/55">{label}</span>
      <span className="break-all text-right font-medium">{value}</span>
    </div>
  );
}

/** The image stage: wheel, buttons, double-tap and pinch zoom; drag to pan once zoomed; click outside to close. */
function ImageStage({ file, url, showDetails, onToggleDetails, onClose }: { file: File; url: string; showDetails: boolean; onToggleDetails: () => void; onClose: () => void }) {
  const [scale, setScale] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const [gesturing, setGesturing] = useState(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ startDist: number; startScale: number } | null>(null);
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const zoomed = scale > 1;

  const clamp = (value: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, value));
  const zoomBy = (delta: number) => setScale((s) => clamp(s + delta));
  const resetZoom = () => {
    setScale(1);
    setPan({ x: 0, y: 0 });
  };

  useEffect(() => {
    if (scale === 1) setPan({ x: 0, y: 0 });
  }, [scale]);

  const distance = () => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };

  function onPointerDown(e: PointerEvent<HTMLImageElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      pinch.current = { startDist: distance(), startScale: scale };
      drag.current = null;
    } else if (zoomed) {
      drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
    }
    setGesturing(true);
  }

  function onPointerMove(e: PointerEvent<HTMLImageElement>) {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && pointers.current.size === 2) {
      if (pinch.current.startDist > 0) setScale(clamp((distance() / pinch.current.startDist) * pinch.current.startScale));
    } else if (drag.current) {
      setPan({ x: drag.current.px + e.clientX - drag.current.x, y: drag.current.py + e.clientY - drag.current.y });
    }
  }

  function endPointer(e: PointerEvent<HTMLImageElement>) {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2 && pinch.current) {
      pinch.current = null;
      if (scale <= 1.05) resetZoom();
    }
    if (pointers.current.size === 0) {
      drag.current = null;
      setGesturing(false);
    }
  }

  const ext = /\.([^.]+)$/.exec(file.name)?.[1]?.toUpperCase() ?? file.type.split("/")[1]?.toUpperCase() ?? "Image";

  return (
    <>
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden pb-20" onWheel={(e) => zoomBy(e.deltaY < 0 ? 0.35 : -0.35)} onClick={onClose}>
        <img
          src={url}
          alt={file.name}
          draggable={false}
          onLoad={(e) => setDims({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={() => (zoomed ? resetZoom() : setScale(DOUBLE_TAP_SCALE))}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endPointer}
          onPointerCancel={endPointer}
          // The stage reserves the control pill's space (pb-20) and the height leaves room for the top bar, so the pill never covers the receipt.
          className={`max-h-[calc(100dvh-10rem)] max-w-[94vw] touch-none select-none rounded-lg object-contain shadow-2xl sm:max-w-[86vw] ${
            gesturing ? "" : "motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-[cubic-bezier(0.22,1,0.36,1)]"
          }`}
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale}) rotate(${rotation}deg)`,
            cursor: zoomed ? (gesturing ? "grabbing" : "grab") : "zoom-in",
          }}
        />

        {showDetails ? (
          <div
            onClick={(e) => e.stopPropagation()}
            className="anim-enter absolute right-3 top-3 z-30 w-[min(18rem,80vw)] rounded-2xl bg-neutral-900/85 p-4 text-sm text-white/90 ring-1 ring-white/10 backdrop-blur-xl sm:right-5"
          >
            <p className="mb-2.5 text-xs font-semibold text-white/55">Details</p>
            <div className="space-y-1.5">
              <DetailRow label="Name" value={file.name} />
              {dims ? <DetailRow label="Dimensions" value={`${dims.w} × ${dims.h} px`} /> : null}
              <DetailRow label="Type" value={ext} />
              <DetailRow label="Size" value={formatSize(file.size)} />
            </div>
          </div>
        ) : null}
      </div>

      <div className="absolute bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-full bg-white/10 p-1 ring-1 ring-white/10 backdrop-blur">
        <IconButton label="Zoom out" onClick={() => zoomBy(-0.5)} disabled={scale <= MIN_SCALE}>
          <Icon d={ICONS.minus} />
        </IconButton>
        <IconButton label="Reset zoom" onClick={resetZoom} disabled={!zoomed}>
          <Icon d={ICONS.reset} />
        </IconButton>
        <IconButton label="Zoom in" onClick={() => zoomBy(0.5)} disabled={scale >= MAX_SCALE}>
          <Icon d={ICONS.plus} />
        </IconButton>
        <IconButton label="Rotate" onClick={() => setRotation((r) => (r + 90) % 360)}>
          <Icon d={ICONS.rotate} />
        </IconButton>
        <span className="mx-0.5 h-5 w-px bg-white/15" aria-hidden="true" />
        <IconButton label="Details" active={showDetails} onClick={onToggleDetails}>
          <Icon d={ICONS.info} />
        </IconButton>
      </div>
    </>
  );
}

export function ReceiptViewer({ file, url, onClose }: { file: File; url: string; onClose: () => void }) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [closing, setClosing] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const isImage = file.type.startsWith("image/");
  // Fade out first, then unmount; the focus trap hands focus back when it does.
  const requestClose = () => setClosing(true);
  useFocusTrap(panelRef, requestClose);

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Preview of ${file.name}`}
      onAnimationEnd={(e) => closing && e.target === e.currentTarget && onClose()}
      onClick={requestClose}
      className={`${closing ? "anim-backdrop-out" : "anim-backdrop"} fixed inset-0 z-[999] flex flex-col bg-neutral-950/90 backdrop-blur-sm`}
    >
      {/* Top bar: what's open, and the ways out. */}
      <div className="relative z-20 flex shrink-0 items-center justify-between gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex min-w-0 items-center gap-2 text-white">
          <span className="shrink-0 text-white/60">
            <Icon d={isImage ? ICONS.image : ICONS.file} size={16} />
          </span>
          <span className="truncate text-sm text-white/80">{file.name}</span>
          <span className="hidden shrink-0 rounded bg-white/10 px-2 py-0.5 text-[10px] font-bold text-white/60 sm:inline">
            {isImage ? (file.type.split("/")[1] ?? "image").toUpperCase() : "PDF"}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1 rounded-full bg-white/10 p-1 ring-1 ring-white/10 backdrop-blur">
          <a href={url} target="_blank" rel="noreferrer" aria-label="Open in new tab" title="Open in new tab" className={PILL_BUTTON}>
            <Icon d={ICONS.external} />
          </a>
          <span className="mx-0.5 h-5 w-px bg-white/15" aria-hidden="true" />
          <IconButton label="Close preview" onClick={requestClose}>
            <Icon d={ICONS.close} />
          </IconButton>
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col pt-2">
        {isImage ? (
          <ImageStage file={file} url={url} showDetails={showDetails} onToggleDetails={() => setShowDetails((v) => !v)} onClose={requestClose} />
        ) : (
          // The browser's own PDF viewer, as on the main site.
          <div className="flex h-full w-full items-center justify-center px-3 py-4 sm:px-16">
            <div className="h-full w-full max-w-5xl overflow-hidden rounded-xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
              <iframe src={`${url}#toolbar=1&navpanes=0&view=FitH`} title={file.name} className="h-full w-full border-0" />
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
