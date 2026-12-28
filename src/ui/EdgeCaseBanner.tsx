import { AlertTriangle, FileX2, Lock, ScanLine, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { EdgeCaseDiagnostic } from "@/core/diagnostics";
import type { UiStrings } from "@/core/i18n";
import { cn, formatBytes } from "@/lib/utils";

interface EdgeCaseBannerProps {
  diagnostic: EdgeCaseDiagnostic;
  strings: UiStrings;
  compact?: boolean;
  className?: string;
}

export function EdgeCaseBanner({
  diagnostic,
  strings,
  compact = false,
  className,
}: EdgeCaseBannerProps) {
  const isFail = diagnostic.severity === "fail";
  const title =
    diagnostic.kind === "malformed"
      ? strings.diagMalformedTitle
      : diagnostic.kind === "encrypted"
        ? strings.diagEncryptedTitle
        : strings.diagScannedTitle;

  const Icon =
    diagnostic.kind === "malformed"
      ? FileX2
      : diagnostic.kind === "encrypted"
        ? Lock
        : ScanLine;

  return (
    <div
      role="alert"
      data-testid={`edge-case-banner-${diagnostic.kind}`}
      className={cn(
        "border text-xs",
        compact ? "rounded-[4px] p-2.5" : "border-x-0 border-t-0 px-3 py-2 shrink-0",
        isFail
          ? "border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B]"
          : "border-[#FCD34D] bg-[#FFFBEB] text-[#92400E]",
        className,
      )}
    >
      <div className="flex items-start gap-2 min-w-0">
        <Icon className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant={isFail ? "fail" : "warn"}>{diagnostic.ruleId}</Badge>
            <span className="font-semibold text-[#0F172A]">{title}</span>
            <span className="font-mono text-[10px] text-[#64748B]">
              {diagnostic.clause}
            </span>
          </div>
          <p className="text-[11px] leading-snug">{diagnostic.detail}</p>
          <p className="text-[11px] leading-snug text-[#334155]">
            <span className="font-semibold">{strings.diagRemediationLabel}:</span>{" "}
            {diagnostic.remediation}
          </p>
          <p className="text-[10px] font-mono font-medium text-[#475569]">
            {strings.diagQuickFixDisabled}
          </p>
        </div>
      </div>
    </div>
  );
}

interface HighMemoryGuardBannerProps {
  fileName: string;
  byteLength: number;
  estimatedPeakBytes?: number;
  strings: UiStrings;
  onConfirm: () => void;
  onCancel: () => void;
}

export function HighMemoryGuardBanner({
  fileName,
  byteLength,
  estimatedPeakBytes,
  strings,
  onConfirm,
  onCancel,
}: HighMemoryGuardBannerProps) {
  return (
    <div
      role="alertdialog"
      aria-labelledby="high-memory-guard-title"
      aria-describedby="high-memory-guard-desc"
      data-testid="high-memory-guard-banner"
      className="flex flex-wrap items-center justify-between gap-2 border-b border-[#FCA5A5] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B] shrink-0"
    >
      <div className="flex items-start gap-2 min-w-0 flex-1">
        <ShieldAlert
          className="h-4 w-4 shrink-0 mt-0.5 text-[#DC2626]"
          aria-hidden="true"
        />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 hidden sm:inline" aria-hidden="true" />
            <span id="high-memory-guard-title" className="font-semibold">
              {strings.highMemoryTitle}:
            </span>
            <span className="font-mono text-[11px] text-[#0F172A] truncate max-w-[260px]">
              {fileName}
            </span>
            <span className="font-mono text-[10px] tabular-nums">
              ({formatBytes(byteLength)}
              {estimatedPeakBytes !== undefined
                ? `, est. peak ${formatBytes(estimatedPeakBytes)}`
                : ""}
              )
            </span>
          </div>
          <p id="high-memory-guard-desc" className="text-[11px] mt-0.5 text-[#7F1D1D]">
            {strings.highMemoryBody}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <Button variant="outline" size="sm" onClick={onCancel}>
          {strings.highMemoryCancel}
        </Button>
        <Button variant="destructive" size="sm" onClick={onConfirm}>
          {strings.highMemoryConfirm}
        </Button>
      </div>
    </div>
  );
}
