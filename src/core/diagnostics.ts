import type { AuditReport, FontAuditEntry } from "./types";

/** 150 MB client-side RAM guard threshold requiring user confirmation before parsing. */
export const HIGH_MEMORY_GUARD_BYTES = 150 * 1024 * 1024;

export function requiresHighMemoryGuard(byteLength: number): boolean {
  return byteLength > HIGH_MEMORY_GUARD_BYTES;
}

export type EdgeCaseDiagnosticKind = "malformed" | "encrypted" | "scanned";

export interface EdgeCaseDiagnostic {
  kind: EdgeCaseDiagnosticKind;
  ruleId: "PDFUA-PARSE-001" | "PDFUA-SEC-001" | "PDFUA-SCAN-001";
  severity: "fail" | "warn";
  clause: string;
  detail: string;
  remediation: string;
  quickFixDisabled: true;
}

/**
 * Derives a structured UI diagnostic descriptor for malformed, encrypted, or scanned PDFs.
 * Reads `report.classification` first and falls back to issue rule IDs for imported JSON reports.
 */
export function getEdgeCaseDiagnostic(
  report: AuditReport | null,
): EdgeCaseDiagnostic | null {
  if (!report) return null;

  const cls = report.classification;
  const findRule = (ruleId: string) =>
    report.issues.find((issue) => issue.ruleId === ruleId);

  if (
    cls?.kind === "malformed" ||
    report.metadata.isMalformed ||
    Boolean(findRule("PDFUA-PARSE-001"))
  ) {
    const issue = findRule("PDFUA-PARSE-001");
    return {
      kind: "malformed",
      ruleId: "PDFUA-PARSE-001",
      severity: "fail",
      clause: issue?.clause ?? "ISO 32000-1 §7.5",
      detail:
        cls?.reason ??
        issue?.whatFailed ??
        "PDF structure is invalid or corrupted and cannot be parsed.",
      remediation:
        issue?.fix ??
        "Re-export or repair the source file as a valid PDF before running accessibility preflight.",
      quickFixDisabled: true,
    };
  }

  if (
    cls?.kind === "encrypted" ||
    report.metadata.isEncrypted ||
    Boolean(findRule("PDFUA-SEC-001"))
  ) {
    const issue = findRule("PDFUA-SEC-001");
    return {
      kind: "encrypted",
      ruleId: "PDFUA-SEC-001",
      severity: "fail",
      clause: issue?.clause ?? "ISO 14289-1 §7.16",
      detail:
        cls?.reason ??
        issue?.whatFailed ??
        "PDF is encrypted or password-protected; structural streams cannot be audited or patched.",
      remediation:
        issue?.fix ??
        "Remove password or encryption restrictions in the source authoring tool and re-export as an unencrypted PDF/UA-1 file.",
      quickFixDisabled: true,
    };
  }

  if (
    cls?.kind === "scanned" ||
    report.metadata.isScannedImageOnly ||
    Boolean(findRule("PDFUA-SCAN-001"))
  ) {
    const issue = findRule("PDFUA-SCAN-001");
    return {
      kind: "scanned",
      ruleId: "PDFUA-SCAN-001",
      severity: "warn",
      clause: issue?.clause ?? "ISO 14289-1 §7.1 / §7.3",
      detail:
        cls?.reason ??
        issue?.whatFailed ??
        "Scanned or image-only PDF detected with zero extractable text operators.",
      remediation:
        issue?.fix ??
        "Run OCR to create a real text layer, then tag headings, reading order, and /Alt text before re-auditing.",
      quickFixDisabled: true,
    };
  }

  return null;
}

/** Returns true when a report flags one or more embedded cryptographic digital signatures. */
export function hasDigitalSignature(report: AuditReport | null): boolean {
  return Boolean(
    report?.metadata.hasDigitalSignature ||
      report?.classification?.hasDigitalSignature,
  );
}

/**
 * Returns false whenever a report represents a structurally unsupported PDF
 * (malformed, encrypted, scanned/image-only, or explicitly flagged quickFixSupported=false).
 */
export function isQuickFixSupported(report: AuditReport | null): boolean {
  if (!report) return false;
  if (report.metadata.quickFixSupported === false) return false;
  if (report.classification?.quickFixSupported === false) return false;
  if (
    report.metadata.isMalformed ||
    report.metadata.isEncrypted ||
    report.metadata.isScannedImageOnly
  ) {
    return false;
  }
  return getEdgeCaseDiagnostic(report) === null;
}

export type FontCheckStatus = "pass" | "warn" | "fail" | "none";

export interface FontStatusSummary {
  total: number;
  embeddedCount: number;
  unembeddedCustomCount: number;
  unembeddedStd14Count: number;
  toUnicodeCount: number;
  extractableEncodingCount: number;
  unmappedCount: number;
  embeddingStatus: FontCheckStatus;
  toUnicodeStatus: FontCheckStatus;
  fonts: FontAuditEntry[];
}

/**
 * Computes UI-ready font embedding and /ToUnicode status rows from an AuditReport.
 * Uses `report.fonts` when available and falls back to `PDFUA-FONT-001` / `PDFUA-FONT-002`
 * rule results for backwards compatibility with older saved JSON reports.
 */
export function summarizeFontStatus(
  report: AuditReport | null,
): FontStatusSummary {
  const fonts = report?.fonts ?? [];

  if (!report) {
    return {
      total: 0,
      embeddedCount: 0,
      unembeddedCustomCount: 0,
      unembeddedStd14Count: 0,
      toUnicodeCount: 0,
      extractableEncodingCount: 0,
      unmappedCount: 0,
      embeddingStatus: "none",
      toUnicodeStatus: "none",
      fonts: [],
    };
  }

  if (fonts.length > 0) {
    const embeddedCount = fonts.filter((f) => f.isEmbedded).length;
    const unembeddedCustomCount = fonts.filter(
      (f) => !f.isEmbedded && !f.isStandard14,
    ).length;
    const unembeddedStd14Count = fonts.filter(
      (f) => !f.isEmbedded && f.isStandard14,
    ).length;
    const toUnicodeCount = fonts.filter((f) => f.hasToUnicode).length;
    const extractableEncodingCount = fonts.filter(
      (f) => f.hasExtractableEncoding,
    ).length;
    const unmappedCount = fonts.filter((f) => !f.hasExtractableEncoding).length;

    const embeddingStatus: FontCheckStatus =
      unembeddedCustomCount > 0
        ? "fail"
        : unembeddedStd14Count > 0
          ? "warn"
          : "pass";

    const toUnicodeStatus: FontCheckStatus =
      unmappedCount > 0 ? "fail" : "pass";

    return {
      total: fonts.length,
      embeddedCount,
      unembeddedCustomCount,
      unembeddedStd14Count,
      toUnicodeCount,
      extractableEncodingCount,
      unmappedCount,
      embeddingStatus,
      toUnicodeStatus,
      fonts,
    };
  }

  // Fallback for imported JSON reports without per-font details.
  const embedIssues = report.issues.filter((i) => i.ruleId === "PDFUA-FONT-001");
  const unicodeIssues = report.issues.filter((i) => i.ruleId === "PDFUA-FONT-002");

  const embeddingStatus: FontCheckStatus = embedIssues.some(
    (i) => i.severity === "fail",
  )
    ? "fail"
    : embedIssues.some((i) => i.severity === "warn")
      ? "warn"
      : embedIssues.some((i) => i.severity === "pass")
        ? "pass"
        : "none";

  const toUnicodeStatus: FontCheckStatus = unicodeIssues.some(
    (i) => i.severity === "fail",
  )
    ? "fail"
    : unicodeIssues.some((i) => i.severity === "pass")
      ? "pass"
      : "none";

  return {
    total: 0,
    embeddedCount: 0,
    unembeddedCustomCount: embedIssues.filter((i) => i.severity === "fail").length,
    unembeddedStd14Count: embedIssues.filter((i) => i.severity === "warn").length,
    toUnicodeCount: 0,
    extractableEncodingCount: 0,
    unmappedCount: unicodeIssues.filter((i) => i.severity === "fail").length,
    embeddingStatus,
    toUnicodeStatus,
    fonts: [],
  };
}
