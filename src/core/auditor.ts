import {
  PDFArray,
  PDFBool,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFObject,
  PDFRawStream,
  PDFRef,
  PDFString,
  decodePDFRawStream,
} from "pdf-lib";
import {
  classifyLoadedPdf,
  hasRawEncryptMarker,
  precheckPdfBytes,
} from "./classifier";
import {
  formatRuleMessage,
  type AuditIssue,
  type AuditReport,
  type MissingAltFigure,
  type NormalizedBox,
  type PdfMetadataSummary,
  type PdfPreflightClassification,
  type ScreenReaderItem,
  type TagNode,
} from "./types";

const ENGINE_VERSION = "0.1.0";

const BCP47_REGEX = /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/;

function readPdfString(obj: unknown): string | null {
  if (obj instanceof PDFString) return obj.decodeText();
  if (obj instanceof PDFHexString) return obj.decodeText();
  return null;
}

function readPdfBool(obj: unknown): boolean | null {
  if (obj instanceof PDFBool) return obj.asBoolean();
  return null;
}

function readPdfName(obj: unknown): string | null {
  if (obj instanceof PDFName) {
    return obj.decodeText().replace(/^\//, "");
  }
  return null;
}

function readStreamText(stream: PDFRawStream): string {
  try {
    const filter = stream.dict.get(PDFName.of("Filter"));
    const bytes = filter ? decodePDFRawStream(stream).decode() : stream.contents;
    return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  } catch {
    return new TextDecoder("utf-8", { fatal: false }).decode(stream.contents);
  }
}

function parseXmpMetadata(xmp: string): {
  pdfuaidPart: string | null;
  pdfuaidConformance: string | null;
  xmpTitle: string | null;
} {
  const partAttr = xmp.match(/pdfuaid:part\s*=\s*["']([^"']+)["']/i);
  const partElem = xmp.match(/<pdfuaid:part[^>]*>([^<]+)<\/pdfuaid:part>/i);
  const pdfuaidPart = (partAttr?.[1] ?? partElem?.[1] ?? "").trim() || null;

  const confAttr = xmp.match(/pdfuaid:conformance\s*=\s*["']([^"']+)["']/i);
  const confElem = xmp.match(
    /<pdfuaid:conformance[^>]*>([^<]+)<\/pdfuaid:conformance>/i,
  );
  const pdfuaidConformance =
    (confAttr?.[1] ?? confElem?.[1] ?? "").trim() || null;

  const titleMatch = xmp.match(
    /<dc:title[\s\S]*?<rdf:li[^>]*>([\s\S]*?)<\/rdf:li>[\s\S]*?<\/dc:title>/i,
  );
  const xmpTitle = titleMatch?.[1]?.trim() || null;

  return { pdfuaidPart, pdfuaidConformance, xmpTitle };
}

function pdfBBoxToNormalized(
  rect: [number, number, number, number],
  page: number,
  pageWidthPt: number,
  pageHeightPt: number,
): NormalizedBox {
  const [x0, y0, x1, y1] = rect;
  const left = Math.min(x0, x1);
  const right = Math.max(x0, x1);
  const bottom = Math.min(y0, y1);
  const top = Math.max(y0, y1);

  return {
    page,
    x: Math.max(0, Math.min(1, left / pageWidthPt)),
    y: Math.max(0, Math.min(1, (pageHeightPt - top) / pageHeightPt)),
    w: Math.max(0.01, Math.min(1, (right - left) / pageWidthPt)),
    h: Math.max(0.01, Math.min(1, (top - bottom) / pageHeightPt)),
  };
}

function readNodeBBox(
  pdfDoc: PDFDocument,
  dict: PDFDict,
  page: number,
  pageSizes: Map<number, { widthPt: number; heightPt: number }>,
): NormalizedBox | undefined {
  const lookupRect = (container: PDFDict): [number, number, number, number] | null => {
    const raw = container.lookup(PDFName.of("BBox"));
    if (raw instanceof PDFArray && raw.size() >= 4) {
      const nums = [0, 1, 2, 3].map((i) => {
        const item = raw.get(i);
        return item instanceof PDFNumber ? item.asNumber() : Number.NaN;
      });
      if (nums.every((n) => Number.isFinite(n))) {
        return [nums[0], nums[1], nums[2], nums[3]];
      }
    }
    return null;
  };

  let rect = lookupRect(dict);
  if (!rect) {
    const attrObj = dict.get(PDFName.of("A"));
    const resolvedAttr = attrObj ? pdfDoc.context.lookup(attrObj) : undefined;
    if (resolvedAttr instanceof PDFDict) {
      rect = lookupRect(resolvedAttr);
    } else if (resolvedAttr instanceof PDFArray) {
      for (let i = 0; i < resolvedAttr.size(); i++) {
        const item = pdfDoc.context.lookup(resolvedAttr.get(i));
        if (item instanceof PDFDict) {
          rect = lookupRect(item);
          if (rect) break;
        }
      }
    }
  }

  if (!rect) return undefined;
  const size = pageSizes.get(page) ?? { widthPt: 595.28, heightPt: 841.89 };
  return pdfBBoxToNormalized(rect, page, size.widthPt, size.heightPt);
}

function buildRoleMap(pdfDoc: PDFDocument, structRoot: PDFDict): Map<string, string> {
  const map = new Map<string, string>();
  const roleMapObj = structRoot.lookupMaybe(PDFName.of("RoleMap"), PDFDict);
  if (!roleMapObj) return map;

  for (const [k, v] of roleMapObj.entries()) {
    const resolved = pdfDoc.context.lookup(v);
    const keyName = readPdfName(k);
    const valName = readPdfName(resolved);
    if (keyName && valName) {
      map.set(keyName, valName);
    }
  }
  return map;
}

function buildPageRefMap(pdfDoc: PDFDocument): {
  refToPage: Map<string, number>;
  pageSizes: Map<number, { widthPt: number; heightPt: number }>;
  pageSizeList: Array<{ page: number; widthPt: number; heightPt: number }>;
} {
  const refToPage = new Map<string, number>();
  const pageSizes = new Map<number, { widthPt: number; heightPt: number }>();
  const pageSizeList: Array<{ page: number; widthPt: number; heightPt: number }> = [];

  const pages = pdfDoc.getPages();
  pages.forEach((p, idx) => {
    const pageNum = idx + 1;
    const { width, height } = p.getSize();
    pageSizes.set(pageNum, { widthPt: width, heightPt: height });
    pageSizeList.push({ page: pageNum, widthPt: width, heightPt: height });
    if (p.ref) {
      refToPage.set(p.ref.toString(), pageNum);
    }
  });

  return { refToPage, pageSizes, pageSizeList };
}

function extractTagTree(
  pdfDoc: PDFDocument,
  structRoot: PDFDict,
  roleMap: Map<string, string>,
  refToPage: Map<string, number>,
  pageSizes: Map<number, { widthPt: number; heightPt: number }>,
): {
  roots: TagNode[];
  flatNodes: TagNode[];
  flatReadingOrder: TagNode[];
} {
  const flatNodes: TagNode[] = [];
  const flatReadingOrder: TagNode[] = [];
  const visitedRefs = new Set<string>();
  let nodeCounter = 0;
  let orderCounter = 0;

  const resolveRole = (rawType: string): string => {
    let curr = rawType;
    const seen = new Set<string>();
    while (roleMap.has(curr) && !seen.has(curr)) {
      seen.add(curr);
      curr = roleMap.get(curr) ?? curr;
    }
    return curr;
  };

  const visit = (
    raw: PDFObject | undefined,
    inheritedPage: number,
    parentIsArtifact: boolean,
  ): TagNode | null => {
    const objectNumber = raw instanceof PDFRef ? raw.objectNumber : undefined;
    if (raw instanceof PDFRef) {
      const refKey = raw.toString();
      if (visitedRefs.has(refKey)) return null;
      visitedRefs.add(refKey);
    }

    const resolved = raw ? pdfDoc.context.lookup(raw) : undefined;
    if (!(resolved instanceof PDFDict)) return null;

    const sName = readPdfName(resolved.get(PDFName.of("S")));
    if (!sName) return null;

    const normalizedType = resolveRole(sName);
    const id = `tag-${nodeCounter++}`;

    const pgObj = resolved.get(PDFName.of("Pg"));
    const page =
      pgObj instanceof PDFRef ? (refToPage.get(pgObj.toString()) ?? inheritedPage) : inheritedPage;

    const alt = readPdfString(pdfDoc.context.lookup(resolved.get(PDFName.of("Alt")))) ?? undefined;
    const title = readPdfString(pdfDoc.context.lookup(resolved.get(PDFName.of("T")))) ?? undefined;
    const actualText =
      readPdfString(pdfDoc.context.lookup(resolved.get(PDFName.of("ActualText")))) ?? undefined;
    const lang =
      readPdfString(pdfDoc.context.lookup(resolved.get(PDFName.of("Lang")))) ?? undefined;
    const bbox = readNodeBBox(pdfDoc, resolved, page, pageSizes);

    const isArtifact = parentIsArtifact || normalizedType === "Artifact";

    const children: TagNode[] = [];
    const kRaw = resolved.get(PDFName.of("K"));
    const kObj = kRaw ? pdfDoc.context.lookup(kRaw) : undefined;

    if (kObj instanceof PDFArray) {
      for (let i = 0; i < kObj.size(); i++) {
        const entry = kObj.get(i);
        const child = visit(entry, page, isArtifact);
        if (child) children.push(child);
      }
    } else if (kRaw instanceof PDFRef || kObj instanceof PDFDict) {
      const child = visit(kRaw, page, isArtifact);
      if (child) children.push(child);
    }

    const isReadableLeaf =
      !isArtifact &&
      (normalizedType === "Figure" ||
        normalizedType === "TH" ||
        normalizedType === "TD" ||
        /^H[1-6]$/.test(normalizedType) ||
        normalizedType === "P" ||
        normalizedType === "LI" ||
        normalizedType === "Link" ||
        normalizedType === "Caption" ||
        normalizedType === "Table" ||
        (children.length === 0 && Boolean(actualText || title || alt)));

    // Only assign sequential reading order to semantic content nodes (not structural wrappers that hold readable children).
    const hasReadableDescendant = children.some(
      (c) => c.readingOrder !== null || c.children.length > 0,
    );
    const shouldNumber =
      isReadableLeaf && (normalizedType === "Figure" || !hasReadableDescendant);

    const readingOrder = shouldNumber ? ++orderCounter : null;
    const textPreview = actualText ?? alt ?? title ?? undefined;

    const node: TagNode = {
      id,
      type: normalizedType,
      readingOrder,
      title,
      alt,
      actualText,
      textPreview,
      lang,
      page,
      isArtifact,
      bbox,
      objectNumber,
      status: isArtifact ? "info" : "pass",
      issueIds: [],
      children,
    };

    flatNodes.push(node);
    if (shouldNumber) {
      flatReadingOrder.push(node);
    }
    return node;
  };

  const roots: TagNode[] = [];
  const rootKRaw = structRoot.get(PDFName.of("K"));
  const rootKObj = rootKRaw ? pdfDoc.context.lookup(rootKRaw) : undefined;

  if (rootKObj instanceof PDFArray) {
    for (let i = 0; i < rootKObj.size(); i++) {
      const child = visit(rootKObj.get(i), 1, false);
      if (child) roots.push(child);
    }
  } else if (rootKRaw instanceof PDFRef || rootKObj instanceof PDFDict) {
    const child = visit(rootKRaw, 1, false);
    if (child) roots.push(child);
  }

  return { roots, flatNodes, flatReadingOrder };
}

function buildScreenReaderFlow(
  metadata: PdfMetadataSummary,
  flatNodes: TagNode[],
): ScreenReaderItem[] {
  const flow: ScreenReaderItem[] = [];
  let index = 1;

  flow.push({
    index: index++,
    page: 1,
    role: "document",
    text: metadata.title
      ? `${metadata.title}${metadata.lang ? ` (language: ${metadata.lang})` : " (language: unspecified)"}`
      : `Untitled document${metadata.lang ? ` (language: ${metadata.lang})` : " (language: unspecified)"}`,
    severity: metadata.title && metadata.lang ? "pass" : "fail",
  });

  for (const node of flatNodes) {
    if (node.isArtifact) continue;

    if (/^H[1-6]$/.test(node.type)) {
      const level = node.type.slice(1);
      flow.push({
        index: index++,
        tagNodeId: node.id,
        page: node.page,
        role: `heading level ${level}`,
        text: node.actualText ?? node.title ?? node.alt ?? `[Empty ${node.type}]`,
        severity: node.status === "fail" ? "fail" : "info",
        bbox: node.bbox,
      });
    } else if (node.type === "Figure") {
      const hasAlt = Boolean(node.alt && node.alt.trim().length > 0);
      flow.push({
        index: index++,
        tagNodeId: node.id,
        page: node.page,
        role: "graphic",
        text: hasAlt
          ? (node.alt ?? "")
          : "[MISSING ALT TEXT — unlabeled graphic]",
        severity: hasAlt ? "info" : "fail",
        bbox: node.bbox,
      });
    } else if (node.type === "Table") {
      const rows = countDescendants(node, "TR");
      const headers = countDescendants(node, "TH");
      flow.push({
        index: index++,
        tagNodeId: node.id,
        page: node.page,
        role: "table",
        text:
          headers > 0
            ? `Table with ${rows} row(s), ${headers} header cell(s)`
            : `Table with ${rows} row(s) — [NO HEADER CELLS /TH]`,
        severity: headers > 0 && rows > 0 ? "info" : "fail",
        bbox: node.bbox,
      });
    } else if (node.type === "TH") {
      flow.push({
        index: index++,
        tagNodeId: node.id,
        page: node.page,
        role: "column header",
        text: node.actualText ?? node.title ?? "[Header cell]",
        severity: "info",
        bbox: node.bbox,
      });
    } else if (node.type === "TD") {
      flow.push({
        index: index++,
        tagNodeId: node.id,
        page: node.page,
        role: "cell",
        text: node.actualText ?? node.title ?? "[Table cell]",
        severity: "info",
        bbox: node.bbox,
      });
    } else if (node.type === "P" || node.type === "LI" || node.type === "Link" || node.type === "Caption") {
      const content = node.actualText ?? node.title ?? node.alt;
      if (content) {
        flow.push({
          index: index++,
          tagNodeId: node.id,
          page: node.page,
          role: node.type === "Link" ? "link" : node.type === "LI" ? "list item" : "text",
          text: content,
          severity: "info",
          bbox: node.bbox,
        });
      }
    }
  }

  return flow;
}

function countDescendants(node: TagNode, targetType: string): number {
  let total = 0;
  for (const child of node.children) {
    if (child.type === targetType) total++;
    total += countDescendants(child, targetType);
  }
  return total;
}

function computeSummary(
  issues: AuditIssue[],
  figuresTotal: number,
  figuresMissingAlt: number,
  tablesTotal: number,
  headingsCount: number,
  artifactsCount: number,
  contrastChecked: boolean,
): AuditReport["summary"] {
  const fail = issues.filter((i) => i.severity === "fail").length;
  const warn = issues.filter((i) => i.severity === "warn").length;
  const pass = issues.filter((i) => i.severity === "pass").length;
  const totalChecks = issues.length;
  const weighted = pass + fail + warn * 0.5;
  const score =
    weighted > 0 ? Math.max(0, Math.min(100, Math.round((pass / weighted) * 100))) : 0;

  return {
    totalChecks,
    fail,
    warn,
    pass,
    score,
    isCompliant: fail === 0,
    figuresTotal,
    figuresMissingAlt,
    tablesTotal,
    headingsCount,
    artifactsCount,
    contrastChecked,
  };
}

function pushIssue(
  issues: AuditIssue[],
  params: Omit<AuditIssue, "message">,
): void {
  issues.push({
    ...params,
    message: formatRuleMessage(
      params.ruleId,
      params.whatFailed,
      params.expected,
      params.fix,
    ),
  });
}

function markNodeIssue(node: TagNode, issueId: string, severity: "fail" | "warn"): void {
  node.issueIds.push(issueId);
  if (severity === "fail" || node.status !== "fail") {
    node.status = severity;
  }
}

function buildEdgeCaseReport(opts: {
  fileName: string;
  fileSizeBytes: number;
  pageCount: number;
  classification: PdfPreflightClassification;
  issue: Omit<AuditIssue, "message">;
}): AuditReport {
  const issues: AuditIssue[] = [];
  pushIssue(issues, opts.issue);

  const metadata: PdfMetadataSummary = {
    fileName: opts.fileName,
    fileSizeBytes: opts.fileSizeBytes,
    pageCount: opts.pageCount,
    isTagged: false,
    markInfoMarked: null,
    hasStructTreeRoot: false,
    lang: null,
    title: null,
    displayDocTitle: null,
    xmpPresent: false,
    pdfuaidPart: null,
    pdfuaidConformance: null,
    xmpTitle: null,
    producer: null,
    isEncrypted: opts.classification.isEncrypted,
    isScannedImageOnly: opts.classification.isScannedImageOnly,
    isMalformed: opts.classification.kind === "malformed",
    quickFixSupported: opts.classification.quickFixSupported,
  };

  return {
    generatedAt: new Date().toISOString(),
    engineVersion: ENGINE_VERSION,
    metadata,
    summary: computeSummary(issues, 0, 0, 0, 0, 0, false),
    tagTree: [],
    flatReadingOrder: [],
    issues,
    screenReaderFlow: [],
    missingAltFigures: [],
    pageSizes: [],
    classification: opts.classification,
  };
}

export async function auditPdfBytes(
  bytes: Uint8Array,
  fileName = "document.pdf",
): Promise<AuditReport> {
  const precheck = precheckPdfBytes(bytes);
  if (!precheck.ok) {
    const classification: PdfPreflightClassification = {
      kind: "malformed",
      hasPdfHeader: precheck.hasPdfHeader,
      isEncrypted: false,
      accessibilityExtractionAllowed: null,
      isScannedImageOnly: false,
      hasExtractableText: false,
      imageXObjectCount: 0,
      quickFixSupported: false,
      reason: precheck.reason,
    };
    return buildEdgeCaseReport({
      fileName,
      fileSizeBytes: bytes.byteLength,
      pageCount: 0,
      classification,
      issue: {
        id: "rule-parse-malformed",
        ruleId: "PDFUA-PARSE-001",
        standard: "PDF/UA-1",
        clause: "ISO 32000-1 §7.5",
        severity: "fail",
        category: "structure",
        whatFailed: `Input file is not a valid PDF (${precheck.reason ?? "missing %PDF- header"})`,
        expected: "A valid, uncorrupted PDF document beginning with a %PDF- header and valid cross-reference table",
        fix: "Re-export or repair the source file as a valid PDF before running accessibility preflight",
        fixable: false,
      },
    });
  }

  let pdfDoc: PDFDocument;
  try {
    pdfDoc = await PDFDocument.load(bytes, {
      ignoreEncryption: true,
      updateMetadata: false,
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    if (hasRawEncryptMarker(bytes) || /encrypt/i.test(detail)) {
      const classification: PdfPreflightClassification = {
        kind: "encrypted",
        hasPdfHeader: true,
        isEncrypted: true,
        accessibilityExtractionAllowed: false,
        isScannedImageOnly: false,
        hasExtractableText: false,
        imageXObjectCount: 0,
        quickFixSupported: false,
        reason: `Encrypted PDF could not be unlocked for structural inspection (${detail})`,
      };
      return buildEdgeCaseReport({
        fileName,
        fileSizeBytes: bytes.byteLength,
        pageCount: 0,
        classification,
        issue: {
          id: "rule-security-encrypted",
          ruleId: "PDFUA-SEC-001",
          standard: "PDF/UA-1",
          clause: "ISO 14289-1 §7.16",
          severity: "fail",
          category: "security",
          whatFailed: `Document is encrypted or password-protected (${detail})`,
          expected: "Unencrypted PDF or encryption permissions permitting assistive-technology text extraction (P bit 10 = 1)",
          fix: "Remove password/encryption restrictions in the source authoring tool and re-export as an unencrypted PDF/UA-1 file",
          fixable: false,
        },
      });
    }

    const classification: PdfPreflightClassification = {
      kind: "malformed",
      hasPdfHeader: true,
      isEncrypted: false,
      accessibilityExtractionAllowed: null,
      isScannedImageOnly: false,
      hasExtractableText: false,
      imageXObjectCount: 0,
      quickFixSupported: false,
      reason: `Corrupted or invalid PDF structure (${detail})`,
    };
    return buildEdgeCaseReport({
      fileName,
      fileSizeBytes: bytes.byteLength,
      pageCount: 0,
      classification,
      issue: {
        id: "rule-parse-corrupt",
        ruleId: "PDFUA-PARSE-001",
        standard: "PDF/UA-1",
        clause: "ISO 32000-1 §7.5",
        severity: "fail",
        category: "structure",
        whatFailed: `PDF structure is corrupted and cannot be parsed (${detail})`,
        expected: "A valid PDF with intact cross-reference (xref) table, trailer, and object streams",
        fix: "Repair or re-export the PDF from the original authoring application",
        fixable: false,
      },
    });
  }

  const classification = classifyLoadedPdf(pdfDoc, true);
  if (classification.kind === "malformed") {
    return buildEdgeCaseReport({
      fileName,
      fileSizeBytes: bytes.byteLength,
      pageCount: 0,
      classification,
      issue: {
        id: "rule-parse-corrupt-tree",
        ruleId: "PDFUA-PARSE-001",
        standard: "PDF/UA-1",
        clause: "ISO 32000-1 §7.5",
        severity: "fail",
        category: "structure",
        whatFailed: `PDF structure is corrupted and cannot be parsed (${classification.reason ?? "invalid catalog or page tree"})`,
        expected: "A valid PDF with intact cross-reference (xref) table, catalog, and /Pages tree",
        fix: "Repair or re-export the PDF from the original authoring application",
        fixable: false,
      },
    });
  }

  if (classification.isEncrypted) {
    const permDetail =
      classification.accessibilityExtractionAllowed === false
        ? "and restricts assistive-technology text extraction (P bit 10 = 0)"
        : "with an /Encrypt security dictionary";
    return buildEdgeCaseReport({
      fileName,
      fileSizeBytes: bytes.byteLength,
      pageCount: pdfDoc.getPageCount(),
      classification,
      issue: {
        id: "rule-security-encrypted",
        ruleId: "PDFUA-SEC-001",
        standard: "PDF/UA-1",
        clause: "ISO 14289-1 §7.16",
        severity: "fail",
        category: "security",
        whatFailed: `Document is encrypted ${permDetail}; structural streams cannot be audited or patched`,
        expected: "Unencrypted PDF or permissions permitting accessibility extraction without a user password",
        fix: "Remove encryption / password protection in the source PDF and re-run preflight",
        fixable: false,
      },
    });
  }

  const catalog = pdfDoc.catalog;
  const markInfoDict = catalog.lookupMaybe(PDFName.of("MarkInfo"), PDFDict);
  const markInfoMarked = markInfoDict
    ? readPdfBool(markInfoDict.get(PDFName.of("Marked")))
    : null;

  const structRoot = catalog.lookupMaybe(PDFName.of("StructTreeRoot"), PDFDict);
  const hasStructTreeRoot = Boolean(structRoot);

  const lang = readPdfString(catalog.lookup(PDFName.of("Lang")))?.trim() || null;

  const viewerPrefs = catalog.lookupMaybe(PDFName.of("ViewerPreferences"), PDFDict);
  const displayDocTitle = viewerPrefs
    ? readPdfBool(viewerPrefs.get(PDFName.of("DisplayDocTitle")))
    : null;

  const infoTitle = pdfDoc.getTitle()?.trim() || null;
  const producer = pdfDoc.getProducer()?.trim() || null;

  let xmpPresent = false;
  let pdfuaidPart: string | null = null;
  let pdfuaidConformance: string | null = null;
  let xmpTitle: string | null = null;

  const metadataRef = catalog.get(PDFName.of("Metadata"));
  const metadataObj = metadataRef ? pdfDoc.context.lookup(metadataRef) : undefined;
  if (metadataObj instanceof PDFRawStream) {
    xmpPresent = true;
    const xmpText = readStreamText(metadataObj);
    const parsed = parseXmpMetadata(xmpText);
    pdfuaidPart = parsed.pdfuaidPart;
    pdfuaidConformance = parsed.pdfuaidConformance;
    xmpTitle = parsed.xmpTitle;
  }

  const { refToPage, pageSizes, pageSizeList } = buildPageRefMap(pdfDoc);
  const roleMap = structRoot ? buildRoleMap(pdfDoc, structRoot) : new Map<string, string>();
  const { roots, flatNodes, flatReadingOrder } = structRoot
    ? extractTagTree(pdfDoc, structRoot, roleMap, refToPage, pageSizes)
    : { roots: [], flatNodes: [], flatReadingOrder: [] };

  const effectiveTitle = infoTitle || xmpTitle || null;

  const metadata: PdfMetadataSummary = {
    fileName,
    fileSizeBytes: bytes.byteLength,
    pageCount: pdfDoc.getPageCount(),
    isTagged: Boolean(markInfoMarked && hasStructTreeRoot),
    markInfoMarked,
    hasStructTreeRoot,
    lang,
    title: effectiveTitle,
    displayDocTitle,
    xmpPresent,
    pdfuaidPart,
    pdfuaidConformance,
    xmpTitle,
    producer,
    isEncrypted: false,
    isScannedImageOnly: classification.isScannedImageOnly,
    isMalformed: false,
    quickFixSupported: classification.quickFixSupported,
  };

  const issues: AuditIssue[] = [];
  const missingAltFigures: MissingAltFigure[] = [];

  if (classification.isScannedImageOnly) {
    pushIssue(issues, {
      id: "rule-scanned-ocr",
      ruleId: "PDFUA-SCAN-001",
      standard: "PDF/UA-1",
      clause: "ISO 14289-1 §7.1 / §7.3",
      severity: "fail",
      category: "structure",
      whatFailed: `Document is a scanned or image-only PDF (${classification.imageXObjectCount} raster /Image XObject(s) across ${metadata.pageCount} page(s) with no extractable text)`,
      expected: "Searchable text layer with tagged logical structure (/StructTreeRoot) and /Figure /Alt descriptions",
      fix: "Run OCR to create a real text layer, then tag headings, reading order, and /Alt text in your PDF editor",
      fixable: false,
    });
  }

  // 1. Tagged PDF presence (/MarkInfo /Marked true + /StructTreeRoot)
  if (!hasStructTreeRoot || markInfoMarked !== true) {
    const missingParts: string[] = [];
    if (markInfoMarked !== true) missingParts.push("/MarkInfo /Marked true");
    if (!hasStructTreeRoot) missingParts.push("/StructTreeRoot");
    pushIssue(issues, {
      id: "rule-tagged-pdf",
      ruleId: "PDFUA-TAG-001",
      standard: "PDF/UA-1",
      clause: "ISO 14289-1 §7.1",
      severity: "fail",
      category: "structure",
      whatFailed: `Document is not properly tagged (missing ${missingParts.join(" and ")})`,
      expected: "Catalog declares /MarkInfo << /Marked true >> and contains a valid /StructTreeRoot",
      fix: "Re-export the source document as a tagged PDF/UA document with full logical structure",
      fixable: false,
    });
  } else {
    pushIssue(issues, {
      id: "rule-tagged-pdf",
      ruleId: "PDFUA-TAG-001",
      standard: "PDF/UA-1",
      clause: "ISO 14289-1 §7.1",
      severity: "pass",
      category: "structure",
      whatFailed: "Document declares /MarkInfo /Marked true and includes /StructTreeRoot",
      expected: "Tagged logical structure present",
      fix: "No action required",
    });
  }

  // 2. Document Language (/Lang)
  if (!lang) {
    pushIssue(issues, {
      id: "rule-lang",
      ruleId: "PDFUA-LANG-001",
      standard: "PDF/UA-1",
      clause: "ISO 14289-1 §7.2",
      severity: "fail",
      category: "metadata",
      whatFailed: "Document catalog is missing the primary /Lang language tag",
      expected: "A valid BCP-47 language identifier (for example en-US, de-DE, fr-FR, es-ES)",
      fix: "Use Quick-Fix to set /Lang on the PDF document catalog",
      fixable: true,
    });
  } else if (!BCP47_REGEX.test(lang)) {
    pushIssue(issues, {
      id: "rule-lang",
      ruleId: "PDFUA-LANG-001",
      standard: "PDF/UA-1",
      clause: "ISO 14289-1 §7.2",
      severity: "warn",
      category: "metadata",
      whatFailed: `Document /Lang value "${lang}" does not strictly match BCP-47 format`,
      expected: "Standard BCP-47 language tag (for example en-US or de-DE)",
      fix: "Update /Lang in Quick-Fix to a standard BCP-47 tag",
      fixable: true,
    });
  } else {
    pushIssue(issues, {
      id: "rule-lang",
      ruleId: "PDFUA-LANG-001",
      standard: "PDF/UA-1",
      clause: "ISO 14289-1 §7.2",
      severity: "pass",
      category: "metadata",
      whatFailed: `Document language /Lang is declared as "${lang}"`,
      expected: "Valid BCP-47 language identifier present",
      fix: "No action required",
    });
  }

  // 3. Document Title & DisplayDocTitle
  if (!effectiveTitle || displayDocTitle !== true) {
    const reasons: string[] = [];
    if (!effectiveTitle) reasons.push("document title (/Title / dc:title) is missing");
    if (displayDocTitle !== true)
      reasons.push("/ViewerPreferences /DisplayDocTitle is not true");
    pushIssue(issues, {
      id: "rule-title",
      ruleId: "PDFUA-TITLE-001",
      standard: "PDF/UA-1",
      clause: "ISO 14289-1 §7.1",
      severity: "fail",
      category: "metadata",
      whatFailed: `Window title requirement failed: ${reasons.join(" and ")}`,
      expected: "Non-empty document title and /ViewerPreferences << /DisplayDocTitle true >>",
      fix: "Use Quick-Fix to enter a descriptive document title and enable DisplayDocTitle",
      fixable: true,
    });
  } else {
    pushIssue(issues, {
      id: "rule-title",
      ruleId: "PDFUA-TITLE-001",
      standard: "PDF/UA-1",
      clause: "ISO 14289-1 §7.1",
      severity: "pass",
      category: "metadata",
      whatFailed: `Document title "${effectiveTitle}" is set with DisplayDocTitle enabled`,
      expected: "Title metadata and DisplayDocTitle=true present",
      fix: "No action required",
    });
  }

  // 4. XMP PDF/UA identifier (pdfuaid:part)
  if (!xmpPresent || pdfuaidPart !== "1") {
    pushIssue(issues, {
      id: "rule-xmp-pdfua",
      ruleId: "PDFUA-XMP-001",
      standard: "EAA",
      clause: "ISO 14289-1 §5 / XMP",
      severity: "fail",
      category: "metadata",
      whatFailed: !xmpPresent
        ? "Catalog is missing an XMP /Metadata stream with pdfuaid:part"
        : `XMP metadata lacks pdfuaid:part="1" (found: ${pdfuaidPart ?? "none"})`,
      expected: "Uncompressed XMP metadata stream declaring pdfuaid:part = 1",
      fix: "Use Quick-Fix to embed the XMP pdfuaid:part = 1 declaration",
      fixable: true,
    });
  } else {
    pushIssue(issues, {
      id: "rule-xmp-pdfua",
      ruleId: "PDFUA-XMP-001",
      standard: "EAA",
      clause: "ISO 14289-1 §5 / XMP",
      severity: "pass",
      category: "metadata",
      whatFailed: `XMP metadata declares pdfuaid:part="${pdfuaidPart}"`,
      expected: "PDF/UA-1 XMP identifier present",
      fix: "No action required",
    });
  }

  // 5. Logical Heading Hierarchy (H1..H6)
  const headingNodes = flatNodes.filter(
    (n) => !n.isArtifact && /^H[1-6]$/.test(n.type),
  );
  if (headingNodes.length === 0 && hasStructTreeRoot) {
    pushIssue(issues, {
      id: "rule-heading-none",
      ruleId: "PDFUA-HEAD-001",
      standard: "PDF/UA-1",
      clause: "ISO 14289-1 §7.4.2",
      severity: "warn",
      category: "headings",
      whatFailed: "No heading tags (H1-H6) were found in /StructTreeRoot",
      expected: "Documents use hierarchical heading tags beginning with H1",
      fix: "Tag document title and section titles with sequential H1-H6 structure elements",
    });
  } else if (headingNodes.length > 0) {
    let headingFailed = false;
    const firstLevel = Number(headingNodes[0].type.slice(1));
    if (firstLevel !== 1) {
      headingFailed = true;
      const issueId = "rule-heading-start";
      markNodeIssue(headingNodes[0], issueId, "fail");
      pushIssue(issues, {
        id: issueId,
        ruleId: "PDFUA-HEAD-001",
        standard: "PDF/UA-1",
        clause: "ISO 14289-1 §7.4.2",
        severity: "fail",
        category: "headings",
        whatFailed: `First heading in reading order is <${headingNodes[0].type}> instead of <H1>`,
        expected: "Document heading hierarchy starts at H1",
        fix: "Change the primary document heading tag to H1 in the source authoring tool",
        page: headingNodes[0].page,
        tagNodeId: headingNodes[0].id,
        objectNumber: headingNodes[0].objectNumber,
        bbox: headingNodes[0].bbox,
      });
    }

    let prevLevel = firstLevel;
    for (let i = 1; i < headingNodes.length; i++) {
      const node = headingNodes[i];
      const level = Number(node.type.slice(1));
      if (level - prevLevel > 1) {
        headingFailed = true;
        const issueId = `rule-heading-skip-${i}`;
        markNodeIssue(node, issueId, "fail");
        pushIssue(issues, {
          id: issueId,
          ruleId: "PDFUA-HEAD-001",
          standard: "PDF/UA-1",
          clause: "ISO 14289-1 §7.4.2",
          severity: "fail",
          category: "headings",
          whatFailed: `Skipped heading level detected: <H${prevLevel}> followed directly by <${node.type}>${node.actualText ? ` ("${node.actualText.slice(0, 40)}")` : ""}`,
          expected: `Sequential heading increment (H${prevLevel} -> H${prevLevel + 1}) without skipping levels`,
          fix: `Change <${node.type}> to <H${prevLevel + 1}> or insert the intermediate heading level`,
          page: node.page,
          tagNodeId: node.id,
          objectNumber: node.objectNumber,
          bbox: node.bbox,
        });
      }
      prevLevel = level;
    }

    if (!headingFailed) {
      pushIssue(issues, {
        id: "rule-heading-ok",
        ruleId: "PDFUA-HEAD-001",
        standard: "PDF/UA-1",
        clause: "ISO 14289-1 §7.4.2",
        severity: "pass",
        category: "headings",
        whatFailed: `Heading hierarchy is logical across ${headingNodes.length} heading(s) (${headingNodes.map((h) => h.type).join(" -> ")})`,
        expected: "Sequential H1-H6 heading order with no skipped levels",
        fix: "No action required",
      });
    }
  }

  // 6. Figure /Alt text vs decorative /Artifact
  const artifactNodes = flatNodes.filter((n) => n.isArtifact);
  const figureNodes = flatNodes.filter((n) => !n.isArtifact && n.type === "Figure");
  let figuresMissingAlt = 0;

  figureNodes.forEach((fig, idx) => {
    const altTrimmed = fig.alt?.trim() ?? "";
    if (!altTrimmed) {
      figuresMissingAlt++;
      const issueId = `rule-alt-${idx + 1}`;
      markNodeIssue(fig, issueId, "fail");
      missingAltFigures.push({
        tagNodeId: fig.id,
        objectNumber: fig.objectNumber,
        page: fig.page,
        label: fig.title || fig.actualText || `Figure #${idx + 1} (Page ${fig.page})`,
        currentAlt: "",
        bbox: fig.bbox,
      });
      pushIssue(issues, {
        id: issueId,
        ruleId: "PDFUA-ALT-001",
        standard: "PDF/UA-1",
        clause: "ISO 14289-1 §7.3",
        severity: "fail",
        category: "alt-text",
        whatFailed: `/Figure on page ${fig.page}${fig.title ? ` ("${fig.title}")` : ""} is missing /Alt alternative text`,
        expected: "Every non-artifact /Figure has a concise, meaningful /Alt description",
        fix: "Use Quick-Fix to add /Alt text or mark purely decorative graphics as /Artifact",
        page: fig.page,
        tagNodeId: fig.id,
        objectNumber: fig.objectNumber,
        bbox: fig.bbox,
        fixable: true,
      });
    } else {
      pushIssue(issues, {
        id: `rule-alt-ok-${idx + 1}`,
        ruleId: "PDFUA-ALT-001",
        standard: "PDF/UA-1",
        clause: "ISO 14289-1 §7.3",
        severity: "pass",
        category: "alt-text",
        whatFailed: `/Figure on page ${fig.page} includes /Alt text ("${altTrimmed.slice(0, 48)}")`,
        expected: "Descriptive /Alt text present on informative /Figure elements",
        fix: "No action required",
        page: fig.page,
        tagNodeId: fig.id,
        bbox: fig.bbox,
      });
    }
  });

  // 7. Table structure (/Table, /TR, /TH)
  const tableNodes = flatNodes.filter((n) => !n.isArtifact && n.type === "Table");
  tableNodes.forEach((tbl, idx) => {
    const trCount = countDescendants(tbl, "TR");
    const thCount = countDescendants(tbl, "TH");

    if (trCount === 0) {
      const issueId = `rule-tbl-tr-${idx + 1}`;
      markNodeIssue(tbl, issueId, "fail");
      pushIssue(issues, {
        id: issueId,
        ruleId: "PDFUA-TBL-001",
        standard: "PDF/UA-1",
        clause: "ISO 14289-1 §7.5",
        severity: "fail",
        category: "tables",
        whatFailed: `/Table #${idx + 1} on page ${tbl.page} contains no /TR row elements`,
        expected: "Each /Table contains one or more /TR rows with /TH and /TD cells",
        fix: "Wrap table cells in /TR row tags inside the /Table element",
        page: tbl.page,
        tagNodeId: tbl.id,
        objectNumber: tbl.objectNumber,
        bbox: tbl.bbox,
      });
    } else if (thCount === 0) {
      const issueId = `rule-tbl-th-${idx + 1}`;
      markNodeIssue(tbl, issueId, "fail");
      pushIssue(issues, {
        id: issueId,
        ruleId: "PDFUA-TBL-002",
        standard: "PDF/UA-1",
        clause: "ISO 14289-1 §7.5",
        severity: "fail",
        category: "tables",
        whatFailed: `/Table #${idx + 1} on page ${tbl.page} has ${trCount} /TR row(s) but no /TH header cells`,
        expected: "Data tables identify column or row headers using /TH cells",
        fix: "Re-tag header cells from /TD to /TH with appropriate /Scope (/Column or /Row)",
        page: tbl.page,
        tagNodeId: tbl.id,
        objectNumber: tbl.objectNumber,
        bbox: tbl.bbox,
      });
    } else {
      pushIssue(issues, {
        id: `rule-tbl-ok-${idx + 1}`,
        ruleId: "PDFUA-TBL-002",
        standard: "PDF/UA-1",
        clause: "ISO 14289-1 §7.5",
        severity: "pass",
        category: "tables",
        whatFailed: `/Table #${idx + 1} on page ${tbl.page} has ${trCount} /TR row(s) and ${thCount} /TH header cell(s)`,
        expected: "Valid table row and header structure",
        fix: "No action required",
        page: tbl.page,
        tagNodeId: tbl.id,
        bbox: tbl.bbox,
      });
    }
  });

  const screenReaderFlow = buildScreenReaderFlow(metadata, flatNodes);

  return {
    generatedAt: new Date().toISOString(),
    engineVersion: ENGINE_VERSION,
    metadata,
    summary: computeSummary(
      issues,
      figureNodes.length,
      figuresMissingAlt,
      tableNodes.length,
      headingNodes.length,
      artifactNodes.length,
      false,
    ),
    tagTree: roots,
    flatReadingOrder,
    issues,
    screenReaderFlow,
    missingAltFigures,
    pageSizes: pageSizeList,
    classification,
  };
}

/**
 * Merges client-side canvas WCAG 2.2 AA contrast findings into an existing AuditReport,
 * replacing any previous contrast findings for the given page.
 */
export function mergeContrastFindings(
  report: AuditReport,
  pageNumber: number,
  pageContrastIssues: AuditIssue[],
): AuditReport {
  const withoutPageContrast = report.issues.filter(
    (issue) => !(issue.category === "contrast" && (issue.page === pageNumber || !issue.page)),
  );

  const nextIssues = [...withoutPageContrast, ...pageContrastIssues];
  if (pageContrastIssues.length === 0) {
    pushIssue(nextIssues, {
      id: `contrast-pass-p${pageNumber}`,
      ruleId: "WCAG-CONT-001",
      standard: "WCAG 2.2 AA",
      clause: "WCAG 2.2 SC 1.4.3",
      severity: "pass",
      category: "contrast",
      whatFailed: `Sampled canvas text on page ${pageNumber} meets WCAG 2.2 AA contrast ratios`,
      expected: "4.5:1 minimum for normal text, 3.0:1 for large text",
      fix: "No action required",
      page: pageNumber,
    });
  }

  return {
    ...report,
    issues: nextIssues,
    summary: computeSummary(
      nextIssues,
      report.summary.figuresTotal,
      report.summary.figuresMissingAlt,
      report.summary.tablesTotal,
      report.summary.headingsCount,
      report.summary.artifactsCount,
      true,
    ),
  };
}
