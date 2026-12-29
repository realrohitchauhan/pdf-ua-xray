import type { UiStrings } from "@/core/i18n";
import type { AuditReport } from "@/core/types";

export interface AuditAnnouncementOptions {
  isPatched?: boolean;
}

/**
 * Format a concise polite live-region message announcing audit or Quick-Fix re-audit completion.
 */
export function formatAuditAnnouncement(
  report: AuditReport,
  strings: Pick<
    UiStrings,
    | "auditCompletePrefix"
    | "quickFixCompletePrefix"
    | "compliantLabel"
    | "nonCompliantLabel"
    | "summaryFail"
    | "summaryWarn"
    | "summaryPass"
    | "summaryScore"
  >,
  options?: AuditAnnouncementOptions,
): string {
  const prefix = options?.isPatched
    ? strings.quickFixCompletePrefix
    : strings.auditCompletePrefix;
  const status = report.summary.isCompliant
    ? strings.compliantLabel
    : strings.nonCompliantLabel;

  return (
    `${prefix}: ${report.metadata.fileName}. ${status}. ` +
    `${strings.summaryScore} ${report.summary.score}%, ` +
    `${report.summary.fail} ${strings.summaryFail.toLowerCase()}, ` +
    `${report.summary.warn} ${strings.summaryWarn.toLowerCase()}, ` +
    `${report.summary.pass} ${strings.summaryPass.toLowerCase()}.`
  );
}

/**
 * Format an assertive alert announcement when an audit or Quick-Fix action fails.
 */
export function formatActionErrorAnnouncement(
  error: unknown,
  prefix: string,
): string {
  const detail =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "Unexpected error.";
  return `${prefix}: ${detail}`;
}
