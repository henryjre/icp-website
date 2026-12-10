// PDF receipts, rendered with PDF.js so they get the same controls as images. Loaded lazily: PDF.js is large and
// only needed when a PDF receipt is opened.
import { useEffect, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import { ControlButton, Controls, Divider, ICONS, PaneMessage, ZoomControls, ZoomIcon, useZoomPan } from "./ReceiptPane";

// The matching worker is copied into public/ (as on the main site) so Vite serves it as a stable asset.
pdfjs.GlobalWorkerOptions.workerSrc = `${import.meta.env.BASE_URL}pdf.worker.min.mjs`;

export default function PdfReceipt({ url, onFail }: { url: string; onFail: () => void }) {
  const zoom = useZoomPan();
  const [numPages, setNumPages] = useState(0);
  const [page, setPage] = useState(1);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [aspect, setAspect] = useState(1 / Math.SQRT2);

  // Fit the whole page in the pane (width or height, whichever runs out first); zoom multiplies from there.
  useEffect(() => {
    const el = zoom.stageRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setBox({ w: entry.contentRect.width, h: entry.contentRect.height }));
    observer.observe(el);
    return () => observer.disconnect();
  }, [zoom.stageRef]);

  const fitWidth = Math.max(0, Math.min(box.w, box.h * aspect));
  const goTo = (next: number) => {
    setPage(next);
    zoom.reset();
  };

  return (
    <div className="relative h-full">
      <div
        ref={zoom.stageRef}
        {...zoom.handlers}
        className="flex h-full touch-none select-none items-center justify-center overflow-hidden p-4 pb-16"
        style={{ cursor: zoom.cursor }}
      >
        <div style={{ transform: `translate(${zoom.pan.x}px, ${zoom.pan.y}px)` }}>
          <Document
            file={url}
            onLoadSuccess={({ numPages: n }) => setNumPages(n)}
            onLoadError={onFail}
            loading={<PaneMessage>Loading receipt…</PaneMessage>}
            error={<PaneMessage>This PDF couldn&apos;t be shown.</PaneMessage>}
          >
            {fitWidth > 0 ? (
              <Page
                pageNumber={page}
                width={fitWidth * zoom.scale}
                onLoadSuccess={(p) => setAspect(p.originalWidth / p.originalHeight)}
                renderTextLayer={false}
                renderAnnotationLayer={false}
                className="overflow-hidden rounded-lg shadow-2xl"
              />
            ) : null}
          </Document>
        </div>
      </div>

      <Controls>
        {numPages > 1 ? (
          <>
            <ControlButton label="Previous page" onClick={() => goTo(page - 1)} disabled={page <= 1}>
              <ZoomIcon d={ICONS.prev} />
            </ControlButton>
            <span className="tabular-nums-money min-w-12 text-center text-xs font-semibold text-white/80" aria-live="polite">
              {page} / {numPages}
            </span>
            <ControlButton label="Next page" onClick={() => goTo(page + 1)} disabled={page >= numPages}>
              <ZoomIcon d={ICONS.next} />
            </ControlButton>
            <Divider />
          </>
        ) : null}
        <ZoomControls zoom={zoom} />
        <ControlButton label="Reset view" onClick={zoom.reset} disabled={zoom.scale === 1}>
          <ZoomIcon d={ICONS.reset} />
        </ControlButton>
      </Controls>
    </div>
  );
}
