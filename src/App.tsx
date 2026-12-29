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
  const [activeTab, setActiveTab] = useState("issues");
  const [isAuditing, setIsAuditing] = useState(false);
  const [isPatching, setIsPatching] = useState(false);
  const [isPatched, setIsPatched] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [pendingLargeFile, setPendingLargeFile] = useState<PendingLargeFile | null>(
    null,
  );

  const loadPdfBytes = useCallback(
    async (bytes: Uint8Array, name: string, markPatched = false) => {
      setIsAuditing(true);
      try {
        const result = await auditPdfInWorker(bytes, name);
        setPdfBytes(bytes);
        setFileName(name);
        setReport(result);
        setCurrentPage(1);
        setSelectedTagId(null);
        setSelectedIssueId(null);
        setIsPatched(markPatched);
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
      if (!pdfBytes) return;
      setIsPatching(true);
      try {
        const patched = await applyQuickFixInWorker(pdfBytes, payload);
        const patchedName = fileName.endsWith("-patched.pdf")
          ? fileName
          : fileName.replace(/\.pdf$/i, "") + "-patched.pdf";
        await loadPdfBytes(patched, patchedName, true);
      } finally {
        setIsPatching(false);
      }
    },
    [pdfBytes, fileName, loadPdfBytes],
  );

  const handleDownloadPatched = useCallback(() => {
    if (!pdfBytes) return;
    const outName = fileName.endsWith("-patched.pdf")
      ? fileName
      : fileName.replace(/\.pdf$/i, "") + "-patched.pdf";
    triggerDownload(pdfBytes.slice(), outName, "application/pdf");
  }, [pdfBytes, fileName]);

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

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setActiveTab("issues");
        window.requestAnimationFrame(() => {
          document.getElementById("issue-search-input")?.focus();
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
      {/* Drag overlay */}
      {isDragging && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/25 p-6 pointer-events-none">
          <div className="rounded-[6px] border-2 border-dashed border-[#0F766E] bg-white px-8 py-6 text-center">
            <Upload className="mx-auto h-6 w-6 text-[#0F766E]" />
            <p className="mt-2 text-sm font-semibold text-[#0F172A]">
              {strings.dropHint}
            </p>
          </div>
        </div>
      )}

      {/* Top Preflight Toolbar */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#CBD5E1] bg-white px-3 py-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-7 w-7 items-center justify-center rounded-[4px] border border-[#334155] bg-[#334155] text-white shrink-0">
            <ScanSearch className="h-4 w-4" />
          </div>
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="text-sm font-semibold tracking-tight text-[#0F172A] whitespace-nowrap">
              {strings.appTitle}
            </h1>
            <Badge variant="pass" className="hidden sm:inline-flex items-center gap-1 normal-case tracking-normal font-sans font-medium">
              <Lock className="h-2.5 w-2.5" />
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

      {/* High Memory Hard Guard Confirmation (>150 MB) */}
      {pendingLargeFile && (
        <div
          role="alertdialog"
          aria-labelledby="hard-guard-title"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-[#FCA5A5] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B] shrink-0"
        >
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#DC2626]" />
            <span id="hard-guard-title" className="font-semibold">
              {strings.hardGuardTitle}:
            </span>
            <span>
              <span className="font-mono">{pendingLargeFile.file.name}</span>{" "}
              (<span className="font-mono tabular-nums">{formatBytes(pendingLargeFile.byteLength)}</span>,{" "}
              est. peak{" "}
              <span className="font-mono tabular-nums">{formatBytes(pendingLargeFile.estimatedPeakBytes)}</span>
              ). {strings.hardGuardBody}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={handleCancelLargeFile}
            >
              {strings.hardGuardCancel}
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => void handleConfirmLargeFile()}
            >
              {strings.hardGuardConfirm}
            </Button>
          </div>
        </div>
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

      {/* Main 3-Pane Preflight Workbench */}
      <main className="grid flex-1 min-h-0 grid-cols-1 lg:grid-cols-[270px_minmax(0,1fr)_370px] lg:overflow-hidden">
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
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#CBD5E1] bg-white px-3 py-1.5 text-[11px] text-[#475569] shrink-0">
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
