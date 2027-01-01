import { useEffect, useMemo, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Eye,
  AlertOctagon,
  Contrast,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { sampleCanvasContrast, type CanvasTextItem } from "@/core/contrast";
import type { UiStrings } from "@/core/i18n";
import {
  cleanupPdfPage,
  createTransferableBufferCopy,
  destroyPdfLoadingTask,
} from "@/core/memory";
import type { AuditIssue, AuditReport, TagNode } from "@/core/types";
import { cn, ptToMm } from "@/lib/utils";
import {
  resolveCanvasScrollTargetKey,
  scrollElementIntoViewSafely,
} from "./paneSync";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfCanvasPanelProps {
  pdfBytes: Uint8Array | null;
  report: AuditReport | null;
  strings: UiStrings;
  currentPage: number;
  onPageChange: (page: number) => void;
  selectedTagId: string | null;
  selectedIssueId: string | null;
  onSelectTag: (node: TagNode) => void;
  onSelectIssue: (issue: AuditIssue) => void;
  onContrastSampled: (page: number, issues: AuditIssue[]) => void;
}

interface PageDimensionsState {
  bytes: Uint8Array;
  page: number;
  wPt: number;
  hPt: number;
  pxW: number;
  pxH: number;
}

export function PdfCanvasPanel({
  pdfBytes,
  report,
  strings,
  currentPage,
  onPageChange,
  selectedTagId,
  selectedIssueId,
  onSelectTag,
  onSelectIssue,
  onContrastSampled,
}: PdfCanvasPanelProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const tagBoxRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const failBoxRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const docSeqRef = useRef(0);
  const renderSeqRef = useRef(0);
  const [loadedDoc, setLoadedDoc] = useState<{
    bytes: Uint8Array;
    doc: pdfjsLib.PDFDocumentProxy;
  } | null>(null);
  const [zoom, setZoom] = useState(1.1);
  const scrollRef = useRef<HTMLDivElement>(null);
  // On narrow screens, shrink the page to the available width. Zoom still works afterwards.
  useEffect(() => {
    const box = scrollRef.current;
    if (!box || typeof ResizeObserver === "undefined") return;
    let lastWidth = 0;
    const observer = new ResizeObserver(() => {
      const width = box.clientWidth;
      if (width === 0 || width === lastWidth) return;
      lastWidth = width;
      const pageWidth = pageWidthRef.current;
      if (window.innerWidth < 1024 && pageWidth) setZoom(Math.min(1.1, (width - 24) / pageWidth));
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, [pdfBytes]);
  const pageWidthRef = useRef(595);
  const [showReadingOrder, setShowReadingOrder] = useState(true);
  const [showFailBoxes, setShowFailBoxes] = useState(true);
  const [pageDims, setPageDims] = useState<PageDimensionsState | null>(null);
  const [renderError, setRenderError] = useState<{
    bytes: Uint8Array;
    message: string;
  } | null>(null);

  // Effect 1: Parse PDF bytes once per document load (no redundant slice on zoom/page change).
  useEffect(() => {
    if (!pdfBytes) {
      return;
    }

    const seq = ++docSeqRef.current;
    // Clone once so PDF.js worker transfer never detaches the app's master Uint8Array.
    const loadingTask = pdfjsLib.getDocument({
      data: createTransferableBufferCopy(pdfBytes),
    });

    const loadDoc = async () => {
      try {
        setRenderError(null);
        const doc = await loadingTask.promise;
        if (seq !== docSeqRef.current) return;
        setLoadedDoc({ bytes: pdfBytes, doc });
      } catch (err) {
        if (seq !== docSeqRef.current) return;
        setLoadedDoc(null);
        const msg = err instanceof Error ? err.message : String(err);
        if (
          !msg.toLowerCase().includes("cancel") &&
          !msg.toLowerCase().includes("destroyed")
        ) {
          setRenderError({ bytes: pdfBytes, message: msg });
        }
      }
    };

    void loadDoc();

    return () => {
      void destroyPdfLoadingTask(loadingTask);
    };
  }, [pdfBytes]);

  const activeDoc =
    loadedDoc && loadedDoc.bytes === pdfBytes ? loadedDoc.doc : null;
  const activeRenderError =
    renderError && renderError.bytes === pdfBytes ? renderError.message : null;
  const clampedActivePage = activeDoc
    ? Math.max(1, Math.min(currentPage, activeDoc.numPages))
    : currentPage;
  const activePageDims =
    activeDoc &&
    pageDims &&
    pageDims.bytes === pdfBytes &&
    pageDims.page === clampedActivePage
      ? pageDims
      : null;

  // Effect 2: Render active page from cached PDFDocumentProxy and clean up page buffers.
  useEffect(() => {
    if (!activeDoc || !pdfBytes || !canvasRef.current) return;

    const seq = ++renderSeqRef.current;
    let renderTask: pdfjsLib.RenderTask | null = null;
    let activePage: pdfjsLib.PDFPageProxy | null = null;

    const renderPage = async () => {
      try {
        setRenderError(null);
        const safePage = Math.max(1, Math.min(currentPage, activeDoc.numPages));
        activePage = await activeDoc.getPage(safePage);
        if (seq !== renderSeqRef.current) return;

        const baseViewport = activePage.getViewport({ scale: 1 });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = activePage.getViewport({ scale: zoom * dpr });

        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return;

        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);

        const cssWidth = Math.round(baseViewport.width * zoom);
        const cssHeight = Math.round(baseViewport.height * zoom);
        canvas.style.width = `${cssWidth}px`;
        canvas.style.height = `${cssHeight}px`;

        renderTask = activePage.render({
          canvasContext: ctx,
          viewport,
        });
        await renderTask.promise;
        if (seq !== renderSeqRef.current) return;

        pageWidthRef.current = baseViewport.width;
        setPageDims({
          bytes: pdfBytes,
          page: safePage,
          wPt: baseViewport.width,
          hPt: baseViewport.height,
          pxW: cssWidth,
          pxH: cssHeight,
        });

        // Sample actual rendered canvas pixels for WCAG 2.2 AA contrast.
        const textContent = await activePage.getTextContent();
        if (seq !== renderSeqRef.current) return;

        const items: CanvasTextItem[] = textContent.items
          .filter(
            (
              item,
            ): item is typeof item & {
              str: string;
              transform: number[];
              width: number;
              height: number;
              fontName: string;
            } => {
              return (
                "str" in item &&
                Array.isArray((item as { transform?: unknown }).transform)
              );
            },
          )
          .map((item) => ({
            str: item.str,
            transform: item.transform,
            width: item.width,
            height: item.height,
            fontName: item.fontName,
          }));

        // Sample a fixed-scale render so results do not change with zoom or screen size.
        const sampleViewport = activePage.getViewport({ scale: 1.1 });
        const sampleCanvas = document.createElement("canvas");
        sampleCanvas.width = Math.round(sampleViewport.width);
        sampleCanvas.height = Math.round(sampleViewport.height);
        const sampleCtx = sampleCanvas.getContext("2d", { willReadFrequently: true });
        if (!sampleCtx) return;
        renderTask = activePage.render({ canvasContext: sampleCtx, viewport: sampleViewport });
        await renderTask.promise;
        if (seq !== renderSeqRef.current) return;

        const contrastIssues = sampleCanvasContrast(
          sampleCanvas,
          items,
          baseViewport.width,
          baseViewport.height,
          safePage,
        );
        onContrastSampled(safePage, contrastIssues);
      } catch (err) {
        if (seq !== renderSeqRef.current) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (
          !msg.toLowerCase().includes("cancel") &&
          !msg.toLowerCase().includes("destroyed")
        ) {
          setRenderError({ bytes: pdfBytes, message: msg });
        }
      } finally {
        cleanupPdfPage(activePage);
      }
    };

    void renderPage();

    return () => {
      renderTask?.cancel();
      cleanupPdfPage(activePage);
    };
  }, [activeDoc, pdfBytes, currentPage, zoom, onContrastSampled]);

  const pageCount = report?.metadata.pageCount ?? 1;
  const readingOrderBoxes = useMemo(
    () =>
      report?.flatReadingOrder.filter(
        (node) =>
          node.page === currentPage && node.bbox && node.readingOrder !== null,
      ) ?? [],
    [report, currentPage],
  );
  const failIssuesOnPage = useMemo(
    () =>
      report?.issues.filter(
        (issue) =>
          issue.severity === "fail" && issue.page === currentPage && issue.bbox,
      ) ?? [],
    [report, currentPage],
  );

  useEffect(() => {
    if (!activePageDims) return;
    const target = resolveCanvasScrollTargetKey({
      selectedIssueId,
      selectedTagId,
      showFailBoxes,
      showReadingOrder,
      failIssuesOnPage,
      readingOrderBoxes,
    });
    if (!target) return;
    const el =
      target.kind === "issue"
        ? failBoxRefs.current.get(target.id)
        : tagBoxRefs.current.get(target.id);
    scrollElementIntoViewSafely(el);
  }, [
    activePageDims,
    selectedIssueId,
    selectedTagId,
    showFailBoxes,
    showReadingOrder,
    failIssuesOnPage,
    readingOrderBoxes,
  ]);

  return (
    <section
      aria-label={strings.panelCanvas}
      className="flex flex-col min-h-0 bg-[#F1F5F9]"
    >
      {/* Proofing Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#CBD5E1] bg-white px-3 py-1.5">
        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="icon"
            onClick={() => onPageChange(Math.max(1, currentPage - 1))}
            disabled={currentPage <= 1}
            aria-label="Previous page"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </Button>
          <span className="font-mono text-[11px] text-[#334155] tabular-nums px-1">
            {strings.pageLabel} {currentPage} / {pageCount}
          </span>
          <Button
            variant="outline"
            size="icon"
            onClick={() => onPageChange(Math.min(pageCount, currentPage + 1))}
            disabled={currentPage >= pageCount}
            aria-label="Next page"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </Button>

          <span className="mx-1 h-4 w-px bg-[#CBD5E1]" />

          <Button
            variant="outline"
            size="icon"
            onClick={() =>
              setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))
            }
            aria-label="Zoom out"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </Button>
          <span className="font-mono text-[11px] text-[#334155] tabular-nums w-11 text-center">
            {Math.round(zoom * 100)}%
          </span>
          <Button
            variant="outline"
            size="icon"
            onClick={() =>
              setZoom((z) => Math.min(2.0, Number((z + 0.15).toFixed(2))))
            }
            aria-label="Zoom in"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </Button>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            variant={showReadingOrder ? "default" : "outline"}
            size="sm"
            aria-pressed={showReadingOrder}
            onClick={() => setShowReadingOrder((v) => !v)}
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            {strings.overlayReadingOrder}
          </Button>
          <Button
            variant={showFailBoxes ? "destructive" : "outline"}
            size="sm"
            aria-pressed={showFailBoxes}
            onClick={() => setShowFailBoxes((v) => !v)}
          >
            <AlertOctagon className="h-3.5 w-3.5" aria-hidden="true" />
            {strings.overlayFailBoxes}
          </Button>
          {report?.summary.contrastChecked && (
            <span className="hidden xl:inline-flex items-center gap-1 rounded-[4px] border border-[#CBD5E1] bg-[#F8FAFC] px-2 py-1 font-mono text-[10px] text-[#334155]">
              <Contrast className="h-3 w-3 text-[#0F766E]" />
              {strings.contrastComplete}
            </span>
          )}
        </div>
      </div>

      {/* Proofing Sheet Viewport */}
      <div ref={scrollRef} className="flex-1 overflow-auto p-3 lg:p-6 flex flex-col items-center">
        {activePageDims && (
          <div
            className="mb-1.5 flex items-center justify-between font-mono text-[10px] text-[#64748B] tabular-nums"
            style={{ width: activePageDims.pxW }}
          >
            <span>{report?.metadata.fileName ?? "document.pdf"}</span>
            <span>
              {ptToMm(activePageDims.wPt)} × {ptToMm(activePageDims.hPt)} (
              {Math.round(activePageDims.wPt)}×{Math.round(activePageDims.hPt)}{" "}
              pt)
            </span>
          </div>
        )}

        {activeRenderError ? (
          <div className="max-w-md rounded-[6px] border border-[#FCA5A5] bg-[#FEF2F2] p-4 text-xs text-[#991B1B]">
            <p className="font-semibold">PDF render error</p>
            <p className="mt-1 font-mono text-[11px]">{activeRenderError}</p>
          </div>
        ) : (
          <div className="proofing-sheet relative inline-block select-none">
            <canvas ref={canvasRef} className="block" />

            {/* Reading Order Overlay Layer */}
            {showReadingOrder &&
              activePageDims &&
              readingOrderBoxes.map((node) => {
                const box = node.bbox!;
                const isSelected = node.id === selectedTagId;
                const overlayLabel = `Reading order #${node.readingOrder} <${node.type}>${node.alt ? ` — ${node.alt}` : ""}`;
                return (
                  <button
                    key={node.id}
                    ref={(el) => {
                      if (el) {
                        tagBoxRefs.current.set(node.id, el);
                      } else {
                        tagBoxRefs.current.delete(node.id);
                      }
                    }}
                    type="button"
                    data-tag-id={node.id}
                    aria-label={overlayLabel}
                    aria-current={isSelected ? "true" : undefined}
                    onClick={() => onSelectTag(node)}
                    title={`#${node.readingOrder} <${node.type}>${node.alt ? ` — ${node.alt}` : ""}`}
                    style={{
                      left: `${box.x * 100}%`,
                      top: `${box.y * 100}%`,
                      width: `${box.w * 100}%`,
                      height: `${box.h * 100}%`,
                    }}
                    className={cn(
                      "absolute border transition-colors cursor-pointer bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]",
                      isSelected
                        ? "border-2 border-[#0F766E] bg-[#0F766E]/15 ring-2 ring-[#0F766E] ring-offset-1 z-20"
                        : "border-[#0F766E]/45 border-dashed hover:border-[#0F766E] hover:bg-[#0F766E]/5 z-10",
                    )}
                  >
                    <span className="absolute -top-2.5 -left-2.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[3px] border border-white bg-[#0F766E] px-1 font-mono text-[9px] font-semibold text-white tabular-nums">
                      {node.readingOrder}
                    </span>
                  </button>
                );
              })}

            {/* Red Fail Highlight Layer */}
            {showFailBoxes &&
              activePageDims &&
              failIssuesOnPage.map((issue) => {
                const box = issue.bbox!;
                const isSelected = issue.id === selectedIssueId;
                return (
                  <button
                    key={`fail-${issue.id}`}
                    ref={(el) => {
                      if (el) {
                        failBoxRefs.current.set(issue.id, el);
                      } else {
                        failBoxRefs.current.delete(issue.id);
                      }
                    }}
                    type="button"
                    data-issue-id={issue.id}
                    aria-label={issue.message}
                    aria-current={isSelected ? "true" : undefined}
                    onClick={() => onSelectIssue(issue)}
                    title={issue.message}
                    style={{
                      left: `${box.x * 100}%`,
                      top: `${box.y * 100}%`,
                      width: `${box.w * 100}%`,
                      height: `${box.h * 100}%`,
                    }}
                    className={cn(
                      "absolute cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2626]",
                      isSelected
                        ? "border-2 border-[#DC2626] bg-[#DC2626]/25 ring-2 ring-[#DC2626] ring-offset-1 z-30"
                        : "border-2 border-[#DC2626]/85 bg-[#DC2626]/10 hover:bg-[#DC2626]/18 z-25",
                    )}
                  >
                    <span className="absolute -top-4 right-0 rounded-[3px] bg-[#DC2626] px-1 py-0 font-mono text-[8px] font-semibold text-white uppercase whitespace-nowrap">
                      {issue.ruleId}
                    </span>
                  </button>
                );
              })}
          </div>
        )}
      </div>
    </section>
  );
}
