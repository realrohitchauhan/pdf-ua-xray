import { useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  Play,
  Square,
  Wrench,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ShieldAlert,
  Volume2,
  ListChecks,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  getEdgeCaseDiagnostic,
  hasDigitalSignature,
  isQuickFixSupported,
  summarizeFontStatus,
} from "@/core/diagnostics";
import type { UiStrings } from "@/core/i18n";
import type {
  AuditIssue,
  AuditReport,
  AuditSeverity,
  QuickFixPayload,
  ScreenReaderItem,
} from "@/core/types";
import { cn } from "@/lib/utils";
import { EdgeCaseBanner } from "@/ui/EdgeCaseBanner";
import {
  advanceScreenReaderPlayback,
  patchQuickFixDraft,
  resolveQuickFixFormValues,
  resolveScreenReaderDisplay,
  selectScreenReaderIndex,
  startScreenReaderPlayback,
  stopScreenReaderPlayback,
  type QuickFixDraft,
  type ScreenReaderPlaybackState,
} from "./inspectorState";
import { scrollElementIntoViewSafely } from "./paneSync";

interface InspectorPanelProps {
  report: AuditReport | null;
  strings: UiStrings;
  activeTab: string;
  onTabChange: (tab: string) => void;
  selectedTagId?: string | null;
  selectedIssueId: string | null;
  onSelectIssue: (issue: AuditIssue) => void;
  onSelectScreenReaderItem?: (item: ScreenReaderItem) => void;
  onFocusAltFigure?: (tagNodeId: string, page: number) => void;
  onApplyQuickFix: (payload: QuickFixPayload) => Promise<void>;
  onDownloadPatched: () => void;
  isPatching: boolean;
  isPatched: boolean;
}

const LANG_PRESETS = ["en-US", "de-DE", "fr-FR", "es-ES", "nl-NL", "it-IT"];

export function InspectorPanel({
  report,
  strings,
  activeTab,
  onTabChange,
  selectedTagId = null,
  selectedIssueId,
  onSelectIssue,
  onSelectScreenReaderItem,
  onFocusAltFigure,
  onApplyQuickFix,
  onDownloadPatched,
  isPatching,
  isPatched,
}: InspectorPanelProps) {
  const [filter, setFilter] = useState<"all" | AuditSeverity>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [quickFixDraft, setQuickFixDraft] = useState<QuickFixDraft | null>(null);
  const [sigAckReportKey, setSigAckReportKey] = useState<string | null>(null);
  const [srState, setSrState] = useState<ScreenReaderPlaybackState | null>(null);

  const issueRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const srRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const altFieldRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  // Derived Quick-Fix form values synced cleanly from report without useEffect setState.
  const formValues = resolveQuickFixFormValues(report, quickFixDraft);
  const { docTitle, displayDocTitle, lang, setPdfuaid, altInputs } = formValues;

  // Derived Screen-Reader playback/selection state synced with selectedTagId.
  const srDisplay = resolveScreenReaderDisplay(report, srState, selectedTagId);

  const applyBtnRef = useRef<HTMLButtonElement | null>(null);
  const wasPatchingRef = useRef(false);

  useEffect(() => {
    // Re-focus the Quick-Fix submit button when it re-enables if focus dropped to document.body.
    if (wasPatchingRef.current && !isPatching) {
      if (document.activeElement === document.body) {
        applyBtnRef.current?.focus();
      }
    }
    wasPatchingRef.current = isPatching;
  }, [isPatching]);

  useEffect(() => {
    if (!srDisplay.playing || !report) return;
    const flow = report.screenReaderFlow;
    if (flow.length === 0) return;

    const timer = window.setTimeout(() => {
      const { nextState, nextItem } = advanceScreenReaderPlayback(srState, flow);
      setSrState(nextState);
      if (nextItem) {
        onSelectScreenReaderItem?.(nextItem);
      }
    }, 1100);

    return () => window.clearTimeout(timer);
  }, [
    srDisplay.playing,
    srDisplay.activeIdx,
    srState,
    report,
    onSelectScreenReaderItem,
  ]);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredIssues = useMemo(
    () =>
      report?.issues.filter((issue) => {
        if (filter !== "all" && issue.severity !== filter) return false;
        if (!normalizedQuery) return true;
        return (
          issue.ruleId.toLowerCase().includes(normalizedQuery) ||
          issue.message.toLowerCase().includes(normalizedQuery) ||
          issue.clause.toLowerCase().includes(normalizedQuery) ||
          issue.standard.toLowerCase().includes(normalizedQuery)
        );
      }) ?? [],
    [report, filter, normalizedQuery],
  );

  const isSelectedIssueVisible = Boolean(
    selectedIssueId && filteredIssues.some((issue) => issue.id === selectedIssueId),
  );

  useEffect(() => {
    if (activeTab !== "issues" || !selectedIssueId || !isSelectedIssueVisible) {
      return;
    }
    scrollElementIntoViewSafely(issueRefs.current.get(selectedIssueId));
  }, [activeTab, selectedIssueId, isSelectedIssueVisible]);

  useEffect(() => {
    if (activeTab !== "screen-reader" || srDisplay.activeIdx === null) {
      return;
    }
    scrollElementIntoViewSafely(srRefs.current.get(srDisplay.activeIdx));
  }, [activeTab, srDisplay.activeIdx, report]);

  useEffect(() => {
    if (activeTab !== "quick-fix" || !selectedTagId) {
      return;
    }
    scrollElementIntoViewSafely(altFieldRefs.current.get(selectedTagId));
  }, [activeTab, selectedTagId, report]);

  const edgeCaseDiagnostic = getEdgeCaseDiagnostic(report);
  const quickFixAllowed = isQuickFixSupported(report);
  const isSignedPdf = hasDigitalSignature(report);
  const reportKey = report
    ? `${report.generatedAt}:${report.metadata.fileName}:${report.metadata.fileSizeBytes}`
    : null;
  const sigAcknowledged = Boolean(reportKey && sigAckReportKey === reportKey);
  const quickFixReady = quickFixAllowed && (!isSignedPdf || sigAcknowledged);
  const fontSummary = summarizeFontStatus(report);

  const handleSubmitQuickFix = async () => {
    if (!quickFixReady) return;
    const mappedAlts: Record<string, string> = {};
    if (report) {
      for (const fig of report.missingAltFigures) {
        const value = (altInputs[fig.tagNodeId] ?? "").trim();
        if (value) {
          mappedAlts[fig.tagNodeId] = value;
          if (fig.objectNumber !== undefined) {
            mappedAlts[`obj:${fig.objectNumber}`] = value;
          }
        }
      }
    }

    await onApplyQuickFix({
      title: docTitle.trim() || undefined,
      displayDocTitle,
      lang: lang.trim() || undefined,
      setPdfuaidPart1: setPdfuaid,
      pdfuaidPart: setPdfuaid ? "1" : undefined,
      altTexts: mappedAlts,
    });
  };

  return (
    <aside
      aria-label={strings.panelInspector}
      className="flex flex-col min-h-0 border-l border-[#CBD5E1] bg-white"
    >
      {/* Compact Score Summary Strip */}
      {report && (
        <div className="border-b border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2.5">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span
              className={cn(
                "text-[11px] font-semibold flex items-center gap-1.5",
                report.summary.isCompliant ? "text-[#065F46]" : "text-[#991B1B]",
              )}
            >
              {report.summary.isCompliant ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <XCircle className="h-3.5 w-3.5" />
              )}
              {report.summary.isCompliant
                ? strings.compliantLabel
                : strings.nonCompliantLabel}
            </span>
            {isPatched && <Badge variant="accent">{strings.patchedBadge}</Badge>}
          </div>

          <div className="grid grid-cols-4 gap-1.5 font-mono tabular-nums">
            <div className="rounded-[4px] border border-[#E2E8F0] bg-white px-2 py-1">
              <div className="text-[9px] uppercase text-[#64748B]">
                {strings.summaryScore}
              </div>
              <div className="text-sm font-semibold text-[#0F172A]">
                {report.summary.score}%
              </div>
            </div>
            <div className="rounded-[4px] border border-[#FCA5A5] bg-[#FEF2F2] px-2 py-1">
              <div className="text-[9px] uppercase text-[#991B1B]">
                {strings.summaryFail}
              </div>
              <div className="text-sm font-semibold text-[#991B1B]">
                {report.summary.fail}
              </div>
            </div>
            <div className="rounded-[4px] border border-[#FCD34D] bg-[#FFFBEB] px-2 py-1">
              <div className="text-[9px] uppercase text-[#92400E]">
                {strings.summaryWarn}
              </div>
              <div className="text-sm font-semibold text-[#92400E]">
                {report.summary.warn}
              </div>
            </div>
            <div className="rounded-[4px] border border-[#6EE7B7] bg-[#ECFDF5] px-2 py-1">
              <div className="text-[9px] uppercase text-[#065F46]">
                {strings.summaryPass}
              </div>
              <div className="text-sm font-semibold text-[#065F46]">
                {report.summary.pass}
              </div>
            </div>
          </div>
        </div>
      )}

      <Tabs
        value={activeTab}
        onValueChange={onTabChange}
        className="flex flex-col flex-1 min-h-0"
      >
        <TabsList aria-label={strings.inspectorTabsLabel}>
          <TabsTrigger value="issues">
            <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />
            {strings.tabIssues}
            {report && report.summary.fail > 0 && (
              <span className="ml-0.5 rounded-[3px] bg-[#DC2626] px-1 font-mono text-[9px] text-white tabular-nums">
                {report.summary.fail}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="screen-reader">
            <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
            {strings.tabScreenReader}
          </TabsTrigger>
          <TabsTrigger value="quick-fix">
            <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
            {strings.tabQuickFix}
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: Audit Issues */}
        <TabsContent value="issues" className="p-3 space-y-2.5">
          {edgeCaseDiagnostic && (
            <EdgeCaseBanner
              diagnostic={edgeCaseDiagnostic}
              strings={strings}
              compact
            />
          )}

          {quickFixAllowed && isSignedPdf && (
            <div
              role="alert"
              data-testid="quickfix-signature-warning"
              className="rounded-[4px] border border-[#FCD34D] bg-[#FFFBEB] p-2.5 text-xs text-[#92400E] space-y-2"
            >
              <div className="flex items-start gap-2">
                <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-[#D97706]" aria-hidden="true" />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-semibold text-[#0F172A]">{strings.sigWarningTitle}</p>
                  <p className="text-[11px] leading-snug">{strings.sigWarningBody}</p>
                </div>
              </div>
              <label className="flex items-start gap-2 text-[11px] font-medium text-[#0F172A] cursor-pointer pl-6">
                <input
                  id="qf-sig-ack"
                  type="checkbox"
                  checked={sigAcknowledged}
                  onChange={(e) =>
                    setSigAckReportKey(e.target.checked && reportKey ? reportKey : null)
                  }
                  className="mt-0.5 h-3.5 w-3.5 accent-[#D97706] rounded-[3px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]"
                />
                <span>{strings.sigAcknowledge}</span>
              </label>
            </div>
          )}

          <div className="space-y-2">
            <Input
              id="issue-search-input"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape" && searchQuery) {
                  e.stopPropagation();
                  setSearchQuery("");
                }
              }}
              placeholder="Filter rules or messages (Ctrl+K)..."
              aria-label="Filter audit issues"
              className="h-7 text-[11px]"
            />
            <div
              role="group"
              aria-label={strings.filterSeverityLabel}
              className="flex items-center gap-1 flex-wrap"
            >
              {(["all", "fail", "warn", "pass"] as const).map((key) => {
                const label =
                  key === "all"
                    ? strings.filterAll
                    : key === "fail"
                      ? strings.filterFail
                      : key === "warn"
                        ? strings.filterWarn
                        : strings.filterPass;
                const count =
                  key === "all"
                    ? report?.issues.length ?? 0
                    : key === "fail"
                      ? report?.summary.fail ?? 0
                      : key === "warn"
                        ? report?.summary.warn ?? 0
                        : report?.summary.pass ?? 0;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={filter === key}
                    onClick={() => setFilter(key)}
                    className={cn(
                      "rounded-[4px] border px-2 py-1 text-[10px] font-medium font-mono tabular-nums cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]",
                      filter === key
                        ? "border-[#0F766E] bg-[#F0FDFA] text-[#0F766E]"
                        : "border-[#CBD5E1] bg-white text-[#475569] hover:bg-[#F8FAFC]",
                    )}
                  >
                    {label} ({count})
                  </button>
                );
              })}
            </div>
            <div aria-live="polite" aria-atomic="true" className="sr-only">
              {filteredIssues.length} {strings.issuesShownLabel}
            </div>
          </div>

          <div className="space-y-2">
            {filteredIssues.length === 0 ? (
              <p className="rounded-[4px] border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-[11px] text-[#475569]">
                {strings.noMatchingIssues}
              </p>
            ) : (
              filteredIssues.map((issue) => {
                const isSelected = issue.id === selectedIssueId;
                return (
                  <button
                    key={issue.id}
                    ref={(el) => {
                      if (el) {
                        issueRefs.current.set(issue.id, el);
                      } else {
                        issueRefs.current.delete(issue.id);
                      }
                    }}
                    type="button"
                    data-issue-id={issue.id}
                    aria-current={isSelected ? "true" : undefined}
                    aria-pressed={isSelected}
                    onClick={() => onSelectIssue(issue)}
                    className={cn(
                      "w-full rounded-[4px] border p-2.5 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]",
                      isSelected
                        ? "border-[#0F766E] bg-[#F0FDFA] ring-1 ring-inset ring-[#0F766E]"
                        : issue.severity === "fail"
                          ? "border-[#FCA5A5] bg-[#FEF2F2]/60 hover:bg-[#FEF2F2]"
                          : issue.severity === "warn"
                            ? "border-[#FCD34D] bg-[#FFFBEB]/60 hover:bg-[#FFFBEB]"
                            : "border-[#E2E8F0] bg-white hover:bg-[#F8FAFC]",
                    )}
                  >
                  <div className="flex items-center justify-between gap-1.5 mb-1">
                    <div className="flex items-center gap-1.5">
                      <Badge
                        variant={
                          issue.severity === "fail"
                            ? "fail"
                            : issue.severity === "warn"
                              ? "warn"
                              : "pass"
                        }
                      >
                        {issue.severity}
                      </Badge>
                      <span className="font-mono text-[10px] font-semibold text-[#0F172A]">
                        {issue.ruleId}
                      </span>
                    </div>
                    <span className="font-mono text-[9px] text-[#64748B] tabular-nums">
                      {issue.standard} {issue.page ? `· p.${issue.page}` : ""}
                    </span>
                  </div>

                  <p className="text-[11px] leading-snug text-[#1E293B]">
                    {issue.message}
                  </p>

                  {issue.contrast && (
                    <div className="mt-1.5 space-y-1">
                      <div className="flex items-center gap-2 font-mono text-[10px] text-[#475569]">
                        <span
                          className="inline-block h-3 w-3 rounded-[2px] border border-[#94A3B8]"
                          style={{ backgroundColor: issue.contrast.fgHex }}
                          title={`FG ${issue.contrast.fgHex}`}
                        />
                        <span>{issue.contrast.fgHex}</span>
                        <span>on</span>
                        <span
                          className="inline-block h-3 w-3 rounded-[2px] border border-[#94A3B8]"
                          style={{ backgroundColor: issue.contrast.bgHex }}
                          title={`BG ${issue.contrast.bgHex}`}
                        />
                        <span>{issue.contrast.bgHex}</span>
                        <span
                          className={cn(
                            "font-semibold ml-auto tabular-nums",
                            issue.severity === "fail"
                              ? "text-[#991B1B]"
                              : "text-[#92400E]",
                          )}
                        >
                          {issue.contrast.ratio}:1
                        </span>
                      </div>
                      {issue.contrast.confidence === "low" && issue.contrast.advisory && (
                        <div className="flex items-start gap-1.5 rounded-[3px] border border-[#FCD34D] bg-[#FFFBEB] px-1.5 py-1 text-[10px] text-[#92400E]">
                          <AlertTriangle className="h-3 w-3 shrink-0 mt-0.5" aria-hidden="true" />
                          <span>
                            <span className="font-semibold">{strings.contrastAdvisoryLabel}:</span>{" "}
                            {issue.contrast.advisory}
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {issue.fixable && issue.severity !== "pass" && quickFixAllowed && (
                    <div className="mt-1.5 text-[10px] font-medium text-[#0F766E] flex items-center gap-1">
                      <Wrench className="h-3 w-3" />
                      Fixable in Quick-Fix tab
                    </div>
                  )}
                    </button>
                  );
                })
            )}
          </div>

          {report && (
            <section
              aria-label={strings.fontInspectorHeading}
              data-testid="font-inspector-card"
              className="rounded-[4px] border border-[#CBD5E1] bg-[#F8FAFC] p-2.5 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#334155]">
                  {strings.fontInspectorHeading}
                </h3>
                <span className="font-mono text-[10px] text-[#64748B] tabular-nums">
                  {fontSummary.total}
                </span>
              </div>

              {fontSummary.fonts.length === 0 ? (
                <p className="text-[11px] text-[#64748B]">{strings.fontNoneFound}</p>
              ) : (
                <ul className="divide-y divide-[#E2E8F0] rounded-[4px] border border-[#E2E8F0] bg-white">
                  {fontSummary.fonts.map((font) => (
                    <li
                      key={`${font.page}-${font.name}-${font.baseFont}`}
                      className="px-2 py-1.5 text-[10px] flex flex-wrap items-center justify-between gap-1.5"
                    >
                      <div className="min-w-0">
                        <div className="font-mono font-semibold text-[#0F172A] truncate">
                          {font.baseFont}
                        </div>
                        <div className="font-mono text-[9px] text-[#64748B] tabular-nums">
                          {font.subtype} · p.{font.page}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <Badge
                          variant={
                            font.isEmbedded
                              ? "pass"
                              : font.isStandard14
                                ? "warn"
                                : "fail"
                          }
                        >
                          {font.isEmbedded
                            ? strings.fontEmbedded
                            : font.isStandard14
                              ? strings.fontStd14Warn
                              : strings.fontUnembedded}
                        </Badge>
                        <Badge
                          variant={font.hasExtractableEncoding ? "pass" : "fail"}
                        >
                          {font.hasToUnicode
                            ? strings.fontUnicodeOk
                            : font.hasExtractableEncoding
                              ? strings.fontStdEncoding
                              : strings.fontUnicodeMissing}
                        </Badge>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </TabsContent>

        {/* TAB 2: Live Screen-Reader Simulator */}
        <TabsContent value="screen-reader" className="p-3 space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-xs font-semibold text-[#0F172A]">
                {strings.srHeading}
              </h2>
              <p className="text-[11px] text-[#64748B] mt-0.5">
                {strings.srIntro}
              </p>
            </div>
            <Button
              variant={srDisplay.playing ? "destructive" : "outline"}
              size="sm"
              aria-pressed={srDisplay.playing}
              onClick={() => {
                if (!report) return;
                if (srDisplay.playing) {
                  setSrState(
                    stopScreenReaderPlayback(
                      report.screenReaderFlow,
                      srDisplay.activeIdx,
                    ),
                  );
                } else {
                  const { nextState, firstItem } = startScreenReaderPlayback(
                    report.screenReaderFlow,
                  );
                  setSrState(nextState);
                  if (firstItem) {
                    onSelectScreenReaderItem?.(firstItem);
                  }
                }
              }}
              disabled={!report || report.screenReaderFlow.length === 0}
            >
              {srDisplay.playing ? (
                <Square className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Play className="h-3 w-3" aria-hidden="true" />
              )}
              {srDisplay.playing ? strings.srStop : strings.srPlay}
            </Button>
          </div>

          {!report || report.screenReaderFlow.length === 0 ? (
            <div className="rounded-[4px] border border-[#FCD34D] bg-[#FFFBEB] p-3 text-xs text-[#92400E] flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{strings.srEmpty}</span>
            </div>
          ) : (
            <ol
              aria-label={strings.srHeading}
              className="rounded-[4px] border border-[#CBD5E1] bg-[#F8FAFC] divide-y divide-[#E2E8F0]"
            >
              {report.screenReaderFlow.map((item, idx) => {
                const isActive = srDisplay.activeIdx === idx;
                return (
                  <li key={`${item.index}-${item.role}`}>
                    <button
                      ref={(el) => {
                        if (el) {
                          srRefs.current.set(idx, el);
                        } else {
                          srRefs.current.delete(idx);
                        }
                      }}
                      type="button"
                      data-sr-index={idx}
                      aria-current={isActive ? "step" : undefined}
                      onClick={() => {
                        const { nextState, item: selected } =
                          selectScreenReaderIndex(report.screenReaderFlow, idx);
                        setSrState(nextState);
                        if (selected) {
                          onSelectScreenReaderItem?.(selected);
                        }
                      }}
                      className={cn(
                        "w-full text-left px-2.5 py-2 text-[11px] cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] focus-visible:ring-inset",
                        isActive
                          ? "bg-[#F0FDFA] border-l-2 border-[#0F766E]"
                          : item.severity === "fail"
                            ? "bg-[#FEF2F2]/70 hover:bg-[#FEF2F2]"
                            : "bg-white hover:bg-[#F8FAFC]",
                      )}
                    >
                      <div className="flex items-center gap-2 mb-0.5">
                        <span className="font-mono text-[10px] text-[#64748B] tabular-nums w-5">
                          {String(item.index).padStart(2, "0")}
                        </span>
                        <span
                          className={cn(
                            "font-mono text-[10px] font-semibold",
                            item.severity === "fail"
                              ? "text-[#991B1B]"
                              : "text-[#0F766E]",
                          )}
                        >
                          [{item.role}]
                        </span>
                        <span className="ml-auto font-mono text-[9px] text-[#94A3B8] tabular-nums">
                          p.{item.page}
                        </span>
                      </div>
                      <div
                        className={cn(
                          "pl-7 leading-snug",
                          item.severity === "fail"
                            ? "text-[#991B1B] font-medium"
                            : "text-[#1E293B]",
                        )}
                      >
                        {item.text}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
        </TabsContent>

        {/* TAB 3: Quick-Fix Metadata & Alt-Text Editor */}
        <TabsContent value="quick-fix" className="p-3 space-y-3">
          <div>
            <h2 className="text-xs font-semibold text-[#0F172A]">
              {strings.quickFixHeading}
            </h2>
            <p className="text-[11px] text-[#64748B] mt-0.5">
              {strings.quickFixIntro}
            </p>
          </div>

          {edgeCaseDiagnostic && (
            <EdgeCaseBanner
              diagnostic={edgeCaseDiagnostic}
              strings={strings}
              compact
            />
          )}

          {quickFixAllowed && isSignedPdf && (
            <div
              role="alert"
              data-testid="quickfix-signature-warning"
              className="rounded-[4px] border border-[#FCD34D] bg-[#FFFBEB] p-2.5 text-xs text-[#92400E] space-y-2"
            >
              <div className="flex items-start gap-2">
                <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-[#D97706]" aria-hidden="true" />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-semibold text-[#0F172A]">{strings.sigWarningTitle}</p>
                  <p className="text-[11px] leading-snug">{strings.sigWarningBody}</p>
                </div>
              </div>
              <label className="flex items-start gap-2 text-[11px] font-medium text-[#0F172A] cursor-pointer pl-6">
                <input
                  id="qf-sig-ack"
                  type="checkbox"
                  checked={sigAcknowledged}
                  onChange={(e) =>
                    setSigAckReportKey(e.target.checked && reportKey ? reportKey : null)
                  }
                  className="mt-0.5 h-3.5 w-3.5 accent-[#D97706] rounded-[3px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]"
                />
                <span>{strings.sigAcknowledge}</span>
              </label>
            </div>
          )}

          <fieldset
            disabled={!quickFixAllowed || isPatching}
            className="space-y-3 disabled:opacity-60"
          >
            <div className="space-y-3 rounded-[4px] border border-[#CBD5E1] bg-[#F8FAFC] p-3">
              <div className="space-y-1">
                <label
                  htmlFor="qf-title"
                  className="block text-[11px] font-medium text-[#334155]"
                >
                  {strings.fieldDocTitle}
                </label>
                <Input
                  id="qf-title"
                  value={docTitle}
                  onChange={(e) =>
                    setQuickFixDraft((prev) =>
                      patchQuickFixDraft(prev, report, {
                        docTitle: e.target.value,
                      }),
                    )
                  }
                  placeholder="e.g. Corporate Invoice INV-2026-0419"
                />
              </div>

              <label className="flex items-center gap-2 text-[11px] text-[#0F172A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={displayDocTitle}
                  onChange={(e) =>
                    setQuickFixDraft((prev) =>
                      patchQuickFixDraft(prev, report, {
                        displayDocTitle: e.target.checked,
                      }),
                    )
                  }
                  className="h-3.5 w-3.5 accent-[#0F766E] rounded-[3px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]"
                />
                <span>{strings.fieldDisplayDocTitle}</span>
              </label>

              <div className="space-y-1">
                <label
                  htmlFor="qf-lang"
                  className="block text-[11px] font-medium text-[#334155]"
                >
                  {strings.fieldLang}
                </label>
                <Input
                  id="qf-lang"
                  value={lang}
                  onChange={(e) =>
                    setQuickFixDraft((prev) =>
                      patchQuickFixDraft(prev, report, { lang: e.target.value }),
                    )
                  }
                  placeholder="en-US"
                  className="font-mono"
                />
                <div
                  role="group"
                  aria-label="Language presets"
                  className="flex flex-wrap gap-1 pt-0.5"
                >
                  {LANG_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      aria-pressed={lang === preset}
                      onClick={() =>
                        setQuickFixDraft((prev) =>
                          patchQuickFixDraft(prev, report, { lang: preset }),
                        )
                      }
                      className={cn(
                        "rounded-[3px] border px-1.5 py-0.5 font-mono text-[10px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] disabled:cursor-not-allowed",
                        lang === preset
                          ? "border-[#0F766E] bg-[#F0FDFA] text-[#0F766E]"
                          : "border-[#CBD5E1] bg-white text-[#475569] hover:bg-[#F1F5F9]",
                      )}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-center gap-2 text-[11px] text-[#0F172A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={setPdfuaid}
                  onChange={(e) =>
                    setQuickFixDraft((prev) =>
                      patchQuickFixDraft(prev, report, {
                        setPdfuaid: e.target.checked,
                      }),
                    )
                  }
                  className="h-3.5 w-3.5 accent-[#0F766E] rounded-[3px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]"
                />
                <span>{strings.fieldPdfuaid}</span>
              </label>
            </div>

            <div className="space-y-2 rounded-[4px] border border-[#CBD5E1] bg-[#F8FAFC] p-3">
              <div className="text-[11px] font-medium text-[#334155]">
                {strings.fieldAltTexts}
              </div>
              {!report || report.missingAltFigures.length === 0 ? (
                <p className="text-[11px] text-[#065F46]">{strings.noMissingAlt}</p>
              ) : (
                report.missingAltFigures.map((fig) => {
                  const isSelectedFigure = fig.tagNodeId === selectedTagId;
                  return (
                    <div
                      key={fig.tagNodeId}
                      ref={(el) => {
                        if (el) {
                          altFieldRefs.current.set(fig.tagNodeId, el);
                        } else {
                          altFieldRefs.current.delete(fig.tagNodeId);
                        }
                      }}
                      data-qf-alt-tag={fig.tagNodeId}
                      className={cn(
                        "space-y-1 rounded-[4px] transition-colors",
                        isSelectedFigure
                          ? "border border-[#0F766E] bg-[#F0FDFA] p-2"
                          : "",
                      )}
                    >
                      <label
                        htmlFor={`qf-alt-${fig.tagNodeId}`}
                        className="block font-mono text-[10px] text-[#475569] tabular-nums"
                      >
                        {fig.label} (p.{fig.page})
                      </label>
                      <Input
                        id={`qf-alt-${fig.tagNodeId}`}
                        value={altInputs[fig.tagNodeId] ?? ""}
                        onFocus={() =>
                          onFocusAltFigure?.(fig.tagNodeId, fig.page)
                        }
                        onChange={(e) =>
                          setQuickFixDraft((prev) =>
                            patchQuickFixDraft(prev, report, {
                              altEntry: [fig.tagNodeId, e.target.value],
                            }),
                          )
                        }
                        placeholder="Describe this figure concisely..."
                      />
                    </div>
                  );
                })
              )}
            </div>
          </fieldset>

          <div className="flex flex-col gap-2 pt-1">
            <Button
              ref={applyBtnRef}
              variant="default"
              aria-busy={isPatching}
              onClick={() => void handleSubmitQuickFix()}
              disabled={!quickFixReady || isPatching}
            >
              <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
              {isPatching ? "Patching..." : strings.btnApplyReaudit}
            </Button>
            <Button
              variant="secondary"
              onClick={onDownloadPatched}
              disabled={!quickFixReady}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              {strings.btnDownloadPatched}
            </Button>
          </div>
        </TabsContent>
      </Tabs>
    </aside>
  );
}
