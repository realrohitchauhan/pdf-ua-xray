export type Locale = "EN" | "DE" | "FR" | "ES";

export type AuditSeverity = "fail" | "warn" | "pass";

export type AuditStandard = "PDF/UA-1" | "EAA" | "WCAG 2.2 AA";

export type AuditCategory =
  | "structure"
  | "metadata"
  | "headings"
  | "alt-text"
  | "tables"
  | "contrast"
  | "security";

export type PdfEdgeCaseKind = "valid" | "malformed" | "encrypted" | "scanned";

export interface PdfPreflightClassification {
  kind: PdfEdgeCaseKind;
  hasPdfHeader: boolean;
  isEncrypted: boolean;
  accessibilityExtractionAllowed: boolean | null;
  isScannedImageOnly: boolean;
  hasExtractableText: boolean;
  imageXObjectCount: number;
  quickFixSupported: boolean;
  reason?: string;
}

/** Normalized [0..1] rectangle relative to top-left of the rendered PDF page. */
export interface NormalizedBox {
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TagNode {
  id: string;
  type: string;
  readingOrder: number | null;
  title?: string;
  alt?: string;
  actualText?: string;
  textPreview?: string;
  lang?: string;
  page: number;
  isArtifact: boolean;
  bbox?: NormalizedBox;
  objectNumber?: number;
  status: AuditSeverity | "info";
  issueIds: string[];
  children: TagNode[];
}

export interface ContrastMeta {
  ratio: number;
  required: number;
  fgHex: string;
  bgHex: string;
  fontSizePt: number;
  isLargeText: boolean;
  sampleText: string;
  confidence?: "high" | "low";
  advisory?: string;
  bgVariance?: number;
}

export interface AuditIssue {
  id: string;
  ruleId: string;
  standard: AuditStandard;
  clause: string;
  severity: AuditSeverity;
  category: AuditCategory;
  whatFailed: string;
  expected: string;
  fix: string;
  /** Exact canonical string: [Rule ID] — What failed. Expected: X. Fix: Y. */
  message: string;
  page?: number;
  tagNodeId?: string;
  objectNumber?: number;
  bbox?: NormalizedBox;
  fixable?: boolean;
  contrast?: ContrastMeta;
}

export interface ScreenReaderItem {
  index: number;
  tagNodeId?: string;
  page: number;
  role: string;
  text: string;
  severity: AuditSeverity | "info";
  bbox?: NormalizedBox;
}

export interface MissingAltFigure {
  tagNodeId: string;
  objectNumber?: number;
  page: number;
  label: string;
  currentAlt: string;
  bbox?: NormalizedBox;
}

export interface PdfMetadataSummary {
  fileName: string;
  fileSizeBytes: number;
  pageCount: number;
  isTagged: boolean;
  markInfoMarked: boolean | null;
  hasStructTreeRoot: boolean;
  lang: string | null;
  title: string | null;
  displayDocTitle: boolean | null;
  xmpPresent: boolean;
  pdfuaidPart: string | null;
  pdfuaidConformance: string | null;
  xmpTitle: string | null;
  producer: string | null;
  isEncrypted?: boolean;
  isScannedImageOnly?: boolean;
  isMalformed?: boolean;
  quickFixSupported?: boolean;
}

export interface AuditSummary {
  totalChecks: number;
  fail: number;
  warn: number;
  pass: number;
  score: number;
  isCompliant: boolean;
  figuresTotal: number;
  figuresMissingAlt: number;
  tablesTotal: number;
  headingsCount: number;
  artifactsCount: number;
  contrastChecked: boolean;
  contrastCheckedPages?: number[];
  contrastUncheckedPages?: number[];
}

export interface FontAuditEntry {
  name: string;
  baseFont: string;
  subtype: string;
  page: number;
  isStandard14: boolean;
  isEmbedded: boolean;
  hasToUnicode: boolean;
  hasExtractableEncoding: boolean;
}

export interface AuditReport {
  generatedAt: string;
  engineVersion: string;
  metadata: PdfMetadataSummary;
  summary: AuditSummary;
  tagTree: TagNode[];
  flatReadingOrder: TagNode[];
  issues: AuditIssue[];
  screenReaderFlow: ScreenReaderItem[];
  missingAltFigures: MissingAltFigure[];
  pageSizes: Array<{ page: number; widthPt: number; heightPt: number }>;
  classification?: PdfPreflightClassification;
  fonts?: FontAuditEntry[];
}

export interface QuickFixPayload {
  title?: string;
  displayDocTitle?: boolean;
  lang?: string;
  setPdfuaidPart1?: boolean;
  pdfuaidPart?: string;
  /** Maps tagNodeId (or objectNumber string) to the new /Alt description. */
  altTexts?: Record<string, string>;
}

export function formatRuleMessage(
  ruleId: string,
  whatFailed: string,
  expected: string,
  fix: string,
): string {
  const clean = (s: string) => s.trim().replace(/\.+$/, "");
  return `[${ruleId}] — ${clean(whatFailed)}. Expected: ${clean(expected)}. Fix: ${clean(fix)}.`;
}
