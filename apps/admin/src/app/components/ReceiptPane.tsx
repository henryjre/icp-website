// The receipt half of the payment review dialog: an image or PDF with the controls of the main site's viewers.
// shortcut: image controls follow apps/web/src/app/components/DocumentViewer.tsx and the PDF ones PdfViewer.tsx, without
// motion/react or lucide-react (admin has neither). Keep them in step when either changes.
import { Suspense, lazy, useCallback, useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";

const PdfReceipt = lazy(() => import("./PdfReceipt"));

const MAX_SCALE = 5;
const DOUBLE_CLICK_SCALE = 2.5;

/** Wheel, button, double-click and pinch zoom, plus drag to pan once zoomed. Spread `handlers` on the stage. */
export function useZoomPan() {
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [gesturing, setGesturing] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ startDist: number; startScale: number } | null>(null);
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);

  const clamp = (value: number) => Math.min(MAX_SCALE, Math.max(1, +value.toFixed(2)));
  const zoomBy = useCallback((delta: number) => setScale((s) => clamp(s + delta)), []);
  const reset = useCallback(() => {
    setScale(1);
    setPan({ x: 0, y: 0 });
  }, []);

  useEffect(() => {
    if (scale === 1) setPan({ x: 0, y: 0 });
  }, [scale]);

  // Native and non-passive: React's wheel handler can't preventDefault, and the dialog would scroll instead.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomBy(e.deltaY < 0 ? 0.25 : -0.25);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomBy]);

  const distance = () => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };

  const handlers = {
    onPointerDown(e: PointerEvent<HTMLDivElement>) {
      e.currentTarget.setPointerCapture(e.pointerId);
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.current.size === 2) {
        pinch.current = { startDist: distance(), startScale: scale };
        drag.current = null;
      } else if (scale > 1) {
        drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
      }
      setGesturing(true);
    },
    onPointerMove(e: PointerEvent<HTMLDivElement>) {
      if (!pointers.current.has(e.pointerId)) return;
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch.current && pointers.current.size === 2) {
        if (pinch.current.startDist > 0) setScale(clamp((distance() / pinch.current.startDist) * pinch.current.startScale));
      } else if (drag.current) {
        setPan({ x: drag.current.px + e.clientX - drag.current.x, y: drag.current.py + e.clientY - drag.current.y });
      }
    },
    onPointerUp: endPointer,
    onPointerCancel: endPointer,
    onDoubleClick() {
      if (scale > 1) reset();
      else setScale(DOUBLE_CLICK_SCALE);
    },
  };

  function endPointer(e: PointerEvent<HTMLDivElement>) {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2 && pinch.current) {
      pinch.current = null;
      if (scale <= 1.05) reset();
    }
    if (pointers.current.size === 0) {
      drag.current = null;
      setGesturing(false);
    }
  }

  const cursor = scale > 1 ? (gesturing ? "grabbing" : "grab") : "zoom-in";
  return { scale, pan, zoomBy, reset, gesturing, stageRef, handlers, cursor };
}

function Icon({ d }: { d: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export const ICONS = {
  minus: "M5 12h14",
  plus: "M12 5v14M5 12h14",
  reset: "M3 12a9 9 0 109-9 9.75 9.75 0 00-6.74 2.74L3 8M3 3v5h5",
  rotate: "M21 12a9 9 0 11-9-9c2.52 0 4.93 1 6.74 2.74L21 8M21 3v5h-5",
  info: "M12 22a10 10 0 100-20 10 10 0 000 20zM12 16v-4M12 8h.01",
  prev: "M15 18l-6-6 6-6",
  next: "M9 18l6-6-6-6",
};

export function ControlButton({ label, onClick, disabled, active, children }: { label: string; onClick: () => void; disabled?: boolean; active?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={active}
      disabled={disabled}
      className={`flex h-9 min-w-9 items-center justify-center rounded-full px-1.5 text-white/90 transition-colors hover:bg-white/15 active:scale-95 disabled:cursor-not-allowed disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary ${
        active ? "bg-white/20 text-white" : ""
      }`}
    >
      {children}
    </button>
  );
}

/** The floating control pill along the bottom of the pane. */
export function Controls({ children }: { children: ReactNode }) {
  return (
    <div className="absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-0.5 rounded-full bg-neutral-800/90 p-1 ring-1 ring-white/10 backdrop-blur">
      {children}
    </div>
  );
}

export const Divider = () => <span className="mx-0.5 h-5 w-px bg-white/15" aria-hidden="true" />;

export const ZoomIcon = Icon;

export function ZoomControls({ zoom }: { zoom: ReturnType<typeof useZoomPan> }) {
  return (
    <>
      <ControlButton label="Zoom out" onClick={() => zoom.zoomBy(-0.5)} disabled={zoom.scale <= 1}>
        <Icon d={ICONS.minus} />
      </ControlButton>
      <ControlButton label="Reset zoom" onClick={zoom.reset} disabled={zoom.scale === 1}>
        <span className="tabular-nums-money w-10 text-center text-xs font-semibold">{Math.round(zoom.scale * 100)}%</span>
      </ControlButton>
      <ControlButton label="Zoom in" onClick={() => zoom.zoomBy(0.5)} disabled={zoom.scale >= MAX_SCALE}>
        <Icon d={ICONS.plus} />
      </ControlButton>
    </>
  );
}

function ImageReceipt({ url, label, mimeType }: { url: string; label: string; mimeType: string }) {
  const zoom = useZoomPan();
  const [rotation, setRotation] = useState(0);
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const [details, setDetails] = useState(false);

  return (
    <div className="relative h-full">
      <div
        ref={zoom.stageRef}
        {...zoom.handlers}
        className="flex h-full touch-none select-none items-center justify-center overflow-hidden p-4 pb-16"
        style={{ cursor: zoom.cursor }}
      >
        <img
          src={url}
          alt={label}
          draggable={false}
          onLoad={(e) => setDims({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          className={`max-h-full max-w-full rounded-lg object-contain shadow-2xl ${
            zoom.gesturing ? "" : "motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-[cubic-bezier(0.22,1,0.36,1)]"
          }`}
          style={{ transform: `translate(${zoom.pan.x}px, ${zoom.pan.y}px) scale(${zoom.scale}) rotate(${rotation}deg)` }}
        />
      </div>

      {details ? (
        <div className="anim-enter absolute left-3 top-3 z-30 w-[min(16rem,75%)] rounded-2xl bg-neutral-900/90 p-4 text-sm text-white/90 ring-1 ring-white/10 backdrop-blur-xl">
          <p className="mb-2.5 text-xs font-semibold text-white/55">Details</p>
          <dl className="space-y-1.5">
            {dims ? (
              <div className="flex justify-between gap-4">
                <dt className="text-white/55">Dimensions</dt>
                <dd className="font-medium">{`${dims.w} × ${dims.h} px`}</dd>
              </div>
            ) : null}
            <div className="flex justify-between gap-4">
              <dt className="text-white/55">Type</dt>
              <dd className="font-medium">{mimeType.split("/")[1]?.toUpperCase() ?? mimeType}</dd>
            </div>
          </dl>
        </div>
      ) : null}

      <Controls>
        <ZoomControls zoom={zoom} />
        <ControlButton label="Rotate" onClick={() => setRotation((r) => r + 90)}>
          <Icon d={ICONS.rotate} />
        </ControlButton>
        <Divider />
        <ControlButton label="Details" active={details} onClick={() => setDetails((v) => !v)}>
          <Icon d={ICONS.info} />
        </ControlButton>
      </Controls>
    </div>
  );
}

export function PaneMessage({ children }: { children: ReactNode }) {
  return <div className="flex h-full items-center justify-center p-6 text-center text-sm text-white/60">{children}</div>;
}

/** Remount it per receipt (key) so zoom, page and rotation start fresh. */
export function ReceiptPane({ url, mimeType, label }: { url: string; mimeType: string; label: string }) {
  const [pdfFailed, setPdfFailed] = useState(false);

  if (mimeType.startsWith("image/")) return <ImageReceipt url={url} label={label} mimeType={mimeType} />;
  // If PDF.js can't load the file (blocked by the bucket's CORS rules, say), the browser's own viewer still can.
  if (pdfFailed) return <iframe src={`${url}#view=FitH`} title={label} className="h-full w-full rounded-lg bg-white" />;
  return (
    <Suspense fallback={<PaneMessage>Loading receipt…</PaneMessage>}>
      <PdfReceipt url={url} onFail={() => setPdfFailed(true)} />
    </Suspense>
  );
}
