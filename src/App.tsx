import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  FileCode2,
  FileJson,
  FileText,
  Lock,
  ScanSearch,
  Upload,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { mergeContrastFindings } from "@/core/auditor";
import {
  getEdgeCaseDiagnostic,
  isQuickFixSupported,
} from "@/core/diagnostics";
import { LOCALES, UI_STRINGS } from "@/core/i18n";
import { assessPdfMemory } from "@/core/memory";
import {
  applyQuickFixInWorker,
  auditPdfInWorker,
} from "@/core/pdfWorkerClient";
import { formatReportHtml, formatReportJson } from "@/core/reports";
import { SAMPLE_PDFS } from "@/core/samples";
import type {
  AuditIssue,
  AuditReport,
  Locale,
  QuickFixPayload,
  ScreenReaderItem,
  TagNode,
} from "@/core/types";
import { cn, formatBytes } from "@/lib/utils";
import { EdgeCaseBanner, HighMemoryGuardBanner } from "@/ui/EdgeCaseBanner";
import {
  formatActionErrorAnnouncement,
  formatAuditAnnouncement,
} from "@/ui/announcements";
import { InspectorPanel } from "@/ui/InspectorPanel";
import {
  buildSelectionForFigureFocus,
  buildSelectionForIssue,
  buildSelectionForScreenReaderItem,
  buildSelectionForTag,
} from "@/ui/paneSync";
import { PdfCanvasPanel } from "@/ui/PdfCanvasPanel";
import { TagTreePanel } from "@/ui/TagTreePanel";

const GITHUB_ISSUES_URL =
  "https://github.com/realrohitchauhan/pdf-ua-xray/issues";

interface PendingLargeFile {
  file: File;
  byteLength: number;
  estimatedPeakBytes: number;
}

function triggerDownload(content: BlobPart, filename: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function App() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [locale, setLocale] = useState<Locale>("EN");
  const strings = UI_STRINGS[locale];

  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [fileName, setFileName] = useState<string>("");
  const [report, setReport] = useState<AuditReport | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedTagId, setSelectedTagId] = useState<string | null>(null);
  const [selectedIssueId, setSelectedIssueId] = useState<string | null>(null);
  const [mobilePane, setMobilePane] = useState<"tags" | "preview" | "issues">("preview");
  const [activeTab, setActiveTab] = useState("issues");
  const [isAuditing, setIsAuditing] = useState(false);
  const [isPatching, setIsPatching] = useState(false);
  const [isPatched, setIsPatched] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [pendingLargeFile, setPendingLargeFile] = useState<PendingLargeFile | null>(
    null,
  );
  const [liveMessage, setLiveMessage] = useState("");
  const [alertMessage, setAlertMessage] = useState("");

  // Keep latest localized strings accessible inside stable callbacks without re-triggering initial sample load.
  const stringsRef = useRef(strings);
  useEffect(() => {
    stringsRef.current = strings;
  }, [strings]);

  const loadPdfBytes = useCallback(
    async (bytes: Uint8Array, name: string, markPatched = false) => {
      setIsAuditing(true);
      setAlertMessage("");
      setLiveMessage(stringsRef.current.auditingStatus);
      try {
        const result = await auditPdfInWorker(bytes, name);
        setPdfBytes(bytes);
        setFileName(name);
        setReport(result);
        setCurrentPage(1);
        setSelectedTagId(null);
        setSelectedIssueId(null);
        setIsPatched(markPatched);
        setLiveMessage(
          formatAuditAnnouncement(result, stringsRef.current, {
            isPatched: markPatched,
          }),
        );
      } catch (err) {
        setAlertMessage(
          formatActionErrorAnnouncement(err, stringsRef.current.actionErrorPrefix),
        );
      } finally {
        setIsAuditing(false);
      }
    },
    [],
  );

  // Load the broken corporate invoice DEMO sample immediately so the workbench
  // demonstrates real preflight issues on first paint with zero marketing chrome.
  useEffect(() => {
    const broken = SAMPLE_PDFS.find((s) => s.id === "broken-invoice") ?? SAMPLE_PDFS[0];
    void broken.build().then((bytes) => loadPdfBytes(bytes, broken.fileName, false));
  }, [loadPdfBytes]);

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    // Check RAM boundaries before reading the full file into memory.
    const memory = assessPdfMemory(file.size);
    if (memory.requiresConfirmation) {
      setPendingLargeFile({
        file,
        byteLength: memory.byteLength,
        estimatedPeakBytes: memory.estimatedPeakBytes,
      });
      return;
    }
    setPendingLargeFile(null);
    const buffer = await file.arrayBuffer();
    await loadPdfBytes(new Uint8Array(buffer), file.name, false);
    setActiveTab("issues");
  };

  const handleConfirmLargeFile = useCallback(async () => {
    if (!pendingLargeFile) return;
    const { file } = pendingLargeFile;
    setPendingLargeFile(null);
    const buffer = await file.arrayBuffer();
    await loadPdfBytes(new Uint8Array(buffer), file.name, false);
    setActiveTab("issues");
  }, [pendingLargeFile, loadPdfBytes]);

  const handleCancelLargeFile = useCallback(() => {
    setPendingLargeFile(null);
  }, []);

  const handleLoadSample = async (sampleId: "compliant" | "broken-invoice") => {
    const sample = SAMPLE_PDFS.find((s) => s.id === sampleId);
    if (!sample) return;
    setPendingLargeFile(null);
    const bytes = await sample.build();
    await loadPdfBytes(bytes, sample.fileName, false);
    setActiveTab("issues");
  };

  const handleContrastSampled = useCallback(
    (page: number, pageIssues: AuditIssue[]) => {
      setReport((prev) => {
        if (!prev) return prev;
        return mergeContrastFindings(prev, page, pageIssues);
      });
    },
    [],
  );

  const handleSelectTag = useCallback((node: TagNode) => {
    const next = buildSelectionForTag(node, "issues");
    setSelectedTagId(next.selectedTagId);
    setSelectedIssueId(next.selectedIssueId);
    if (next.currentPage) {
      setCurrentPage(next.currentPage);
    }
    if (node.issueIds.length > 0) {
      setActiveTab("issues");
    }
  }, []);

  const handleSelectIssue = useCallback((issue: AuditIssue) => {
    const next = buildSelectionForIssue(issue, 1);
    setSelectedIssueId(next.selectedIssueId);
    setSelectedTagId(next.selectedTagId);
    if (issue.page) {
      setCurrentPage(issue.page);
    }
    if (next.activeTab) {
      setActiveTab(next.activeTab);
    }
  }, []);

  const handleSelectScreenReaderItem = useCallback(
    (item: ScreenReaderItem) => {
      const next = buildSelectionForScreenReaderItem(item, report?.tagTree ?? []);
      setSelectedTagId(next.selectedTagId);
      setSelectedIssueId(next.selectedIssueId);
      if (next.currentPage) {
        setCurrentPage(next.currentPage);
      }
    },
    [report],
  );

  const handleFocusAltFigure = useCallback(
    (tagNodeId: string, page: number) => {
      const next = buildSelectionForFigureFocus(
        tagNodeId,
        page,
        report?.tagTree ?? [],
      );
      setSelectedTagId(next.selectedTagId);
      setSelectedIssueId(next.selectedIssueId);
      if (next.currentPage) {
        setCurrentPage(next.currentPage);
      }
    },
    [report],
  );

  const handleApplyQuickFix = useCallback(
    async (payload: QuickFixPayload) => {
      if (!pdfBytes || !isQuickFixSupported(report)) return;
      setIsPatching(true);
      setAlertMessage("");
      try {
        const patched = await applyQuickFixInWorker(pdfBytes, payload);
        const patchedName = fileName.endsWith("-patched.pdf")
          ? fileName
          : fileName.replace(/\.pdf$/i, "") + "-patched.pdf";
        await loadPdfBytes(patched, patchedName, true);
      } catch (err) {
        setAlertMessage(
          formatActionErrorAnnouncement(err, stringsRef.current.actionErrorPrefix),
        );
      } finally {
        setIsPatching(false);
      }
    },
    [pdfBytes, report, fileName, loadPdfBytes],
  );

  const handleDownloadPatched = useCallback(() => {
    if (!pdfBytes || !isQuickFixSupported(report)) return;
    const outName = fileName.endsWith("-patched.pdf")
      ? fileName
      : fileName.replace(/\.pdf$/i, "") + "-patched.pdf";
    triggerDownload(pdfBytes.slice(), outName, "application/pdf");
  }, [pdfBytes, report, fileName]);

  const handleExportJson = () => {
    if (!report) return;
    const outName = fileName.replace(/\.pdf$/i, "") + "-audit-report.json";
    triggerDownload(formatReportJson(report), outName, "application/json");
  };

  const handleExportHtml = () => {
    if (!report) return;
    const outName = fileName.replace(/\.pdf$/i, "") + "-audit-report.html";
    triggerDownload(formatReportHtml(report), outName, "text/html;charset=utf-8");
  };

  const isLargeFile = Boolean(
    pdfBytes && assessPdfMemory(pdfBytes.byteLength).exceedsWarning,
  );
  const edgeCaseDiagnostic = getEdgeCaseDiagnostic(report);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setActiveTab("issues");
        const focusSearch = () => {
          document.getElementById("issue-search-input")?.focus();
        };
        window.requestAnimationFrame(() => {
          focusSearch();
          if (document.activeElement?.id !== "issue-search-input") {
            window.requestAnimationFrame(focusSearch);
          }
        });
        return;
      }
      if (e.key === "Escape") {
        setSelectedTagId(null);
        setSelectedIssueId(null);
        setIsDragging(false);
        setPendingLargeFile(null);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  return (
    <div
      className="flex min-h-screen lg:h-screen flex-col lg:overflow-hidden bg-[#F1F5F9] text-[#0F172A]"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setIsDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        const dropped = e.dataTransfer.files[0];
        if (dropped && dropped.name.toLowerCase().endsWith(".pdf")) {
          void handleFileSelected(dropped);
        }
      }}
    >
      {/* Skip link for keyboard navigation */}
      <a
        href="#workbench-main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-[4px] focus:border focus:border-[#0F766E] focus:bg-white focus:px-3 focus:py-1.5 focus:text-xs focus:font-medium focus:text-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
      >
        {strings.skipToWorkbench}
      </a>

      {/* Accessible live regions for audit completion, Quick-Fix re-audit, and errors */}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      >
        {liveMessage}
      </div>
      <div
        role="alert"
        aria-live="assertive"
        aria-atomic="true"
        className="sr-only"
      >
        {alertMessage}
      </div>

      {/* Drag overlay */}
      {isDragging && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/25 p-6 pointer-events-none"
        >
          <div className="rounded-[6px] border-2 border-dashed border-[#0F766E] bg-white px-8 py-6 text-center">
            <Upload className="mx-auto h-6 w-6 text-[#0F766E]" />
            <p className="mt-2 text-sm font-semibold text-[#0F172A]">
              {strings.dropHint}
            </p>
          </div>
        </div>
      )}

      {/* Top Preflight Toolbar */}
      <header
        aria-label={strings.toolbarLabel}
        className="flex flex-wrap items-center justify-between gap-2 border-b border-[#CBD5E1] bg-white px-3 py-2 shrink-0"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-7 w-7 items-center justify-center rounded-[4px] border border-[#334155] bg-[#334155] text-white shrink-0">
            <ScanSearch className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="text-sm font-semibold tracking-tight text-[#0F172A] whitespace-nowrap">
              {strings.appTitle}
            </h1>
            <Badge variant="pass" className="hidden sm:inline-flex items-center gap-1 normal-case tracking-normal font-sans font-medium">
              <Lock className="h-2.5 w-2.5" aria-hidden="true" />
              {strings.localBadge}
            </Badge>
            {report && (
              <span className="hidden md:inline font-mono text-[10px] text-[#64748B] truncate max-w-[200px] tabular-nums">
                {fileName} · {formatBytes(report.metadata.fileSizeBytes)}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,.pdf"
            tabIndex={-1}
            aria-hidden="true"
            className="hidden"
            onChange={(e) => {
              void handleFileSelected(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <Button
            variant="default"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="h-3.5 w-3.5" />
            {strings.openPdf}
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleLoadSample("compliant")}
          >
            <FileText className="h-3.5 w-3.5 text-[#059669]" />
            {strings.sampleCompliant}
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleLoadSample("broken-invoice")}
          >
            <FileText className="h-3.5 w-3.5 text-[#DC2626]" />
            {strings.sampleBroken}
          </Button>

          <span className="mx-0.5 h-4 w-px bg-[#CBD5E1] hidden sm:inline-block" />

          <Button
            variant="outline"
            size="sm"
            onClick={handleExportJson}
            disabled={!report}
          >
            <FileJson className="h-3.5 w-3.5" />
            {strings.exportJson}
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleExportHtml}
            disabled={!report}
          >
            <FileCode2 className="h-3.5 w-3.5" />
            {strings.exportHtml}
          </Button>

          <span className="mx-0.5 h-4 w-px bg-[#CBD5E1] hidden sm:inline-block" />

          {/* Language Switcher EN / DE / FR / ES */}
          <div
            role="group"
            aria-label="Language"
            className="inline-flex rounded-[4px] border border-[#CBD5E1] bg-[#F8FAFC] p-0.5"
          >
            {LOCALES.map((loc) => (
              <button
                key={loc}
                type="button"
                aria-pressed={locale === loc}
                onClick={() => setLocale(loc)}
                className={cn(
                  "rounded-[3px] px-1.5 py-0.5 font-mono text-[10px] font-semibold cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]",
                  locale === loc
                    ? "bg-[#334155] text-white"
                    : "text-[#475569] hover:text-[#0F172A]",
                )}
              >
                {loc}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* High Memory Guard Confirmation (>150 MB) */}
      {pendingLargeFile && (
        <HighMemoryGuardBanner
          fileName={pendingLargeFile.file.name}
          byteLength={pendingLargeFile.byteLength}
          estimatedPeakBytes={pendingLargeFile.estimatedPeakBytes}
          strings={strings}
          onConfirm={() => void handleConfirmLargeFile()}
          onCancel={handleCancelLargeFile}
        />
      )}

      {/* Large File Warning Banner (>50 MB) */}
      {isLargeFile && (
        <div
          role="alert"
          className="flex items-center gap-2 border-b border-[#FCD34D] bg-[#FFFBEB] px-3 py-1.5 text-xs text-[#92400E] shrink-0"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span className="font-semibold">{strings.sizeWarningTitle}:</span>
          <span>{strings.sizeWarningBody}</span>
        </div>
      )}

      {/* Edge-Case Diagnostic Banner (Malformed / Encrypted / Scanned) */}
      {edgeCaseDiagnostic && (
        <EdgeCaseBanner diagnostic={edgeCaseDiagnostic} strings={strings} />
      )}

      {/* Main 3-Pane Preflight Workbench */}
      {/* Small screens show one pane at a time */}
      <div role="group" aria-label="View" className="grid grid-cols-3 border-b border-[#CBD5E1] bg-white lg:hidden">
        {(["tags", "preview", "issues"] as const).map((pane) => (
          <button
            key={pane}
            type="button"
            aria-pressed={mobilePane === pane}
            onClick={() => setMobilePane(pane)}
            className={cn("min-h-11 text-xs font-semibold capitalize cursor-pointer border-b-2",
              mobilePane === pane ? "border-[#0F766E] text-[#0F766E]" : "border-transparent text-[#475569]")}
          >
            {pane}
          </button>
        ))}
      </div>

      <main
        data-pane={mobilePane}
        id="workbench-main"
        tabIndex={-1}
        aria-busy={isAuditing || isPatching}
        className="workbench grid flex-1 min-h-0 grid-cols-1 lg:grid-cols-[270px_minmax(0,1fr)_370px] lg:overflow-hidden focus:outline-none"
      >
        <TagTreePanel
          report={report}
          strings={strings}
          selectedTagId={selectedTagId}
          onSelectTag={handleSelectTag}
        />

        <PdfCanvasPanel
          pdfBytes={pdfBytes}
          report={report}
          strings={strings}
          currentPage={currentPage}
          onPageChange={setCurrentPage}
          selectedTagId={selectedTagId}
          selectedIssueId={selectedIssueId}
          onSelectTag={handleSelectTag}
          onSelectIssue={handleSelectIssue}
          onContrastSampled={handleContrastSampled}
        />

        <InspectorPanel
          report={report}
          strings={strings}
          activeTab={activeTab}
          onTabChange={setActiveTab}
          selectedTagId={selectedTagId}
          selectedIssueId={selectedIssueId}
          onSelectIssue={handleSelectIssue}
          onSelectScreenReaderItem={handleSelectScreenReaderItem}
          onFocusAltFigure={handleFocusAltFigure}
          onApplyQuickFix={handleApplyQuickFix}
          onDownloadPatched={handleDownloadPatched}
          isPatching={isPatching}
          isPatched={isPatched}
        />
      </main>

      {/* Status Footer */}
      <footer
        aria-label={strings.footerLabel}
        className="flex flex-wrap items-center justify-between gap-2 border-t border-[#CBD5E1] bg-white px-3 py-1.5 text-[11px] text-[#475569] shrink-0"
      >
        <div className="flex items-center gap-3 font-mono text-[10px]">
          <span>{isAuditing ? strings.auditingStatus : strings.footerLocal}</span>
          <span className="hidden sm:inline text-[#94A3B8]">
            ISO 14289-1 (PDF/UA-1) · EAA · WCAG 2.2 AA
          </span>
        </div>
        <a
          href={GITHUB_ISSUES_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-[#0F766E] hover:underline rounded-[3px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]"
        >
          {strings.footerReportBug}
        </a>
      </footer>
    </div>
  );
}

export default App;
