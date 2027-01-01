import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFObject,
  PDFRawStream,
  PDFRef,
  decodePDFRawStream,
} from "pdf-lib";
import type { PdfPreflightClassification } from "./types";

const PDF_MAGIC = "%PDF-";
const HEADER_SCAN_BYTES = 1024;
const TRAILER_SCAN_BYTES = 16384;

// Matches PDF text-showing operators with string/hex/array operands:
// (text) Tj | <hex> Tj | (text) ' | <hex> ' | x y (text) " | [...] TJ
const TEXT_OPERATOR_REGEX =
  /(?:\(([^)]*)\)|<([0-9A-Fa-f\s]+)>)\s*(?:Tj|'|")|\[([^\]]*(?:\([^)]*\)|<[0-9A-Fa-f\s]+>)[^\]]*)\]\s*TJ/g;

function hasNonWhitespaceTextOperator(streamText: string): boolean {
  TEXT_OPERATOR_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TEXT_OPERATOR_REGEX.exec(streamText)) !== null) {
    const literal = match[1];
    const hex = match[2];
    const tjArray = match[3];
    if (literal !== undefined && literal.trim().length > 0) return true;
    if (hex !== undefined) {
      const compact = hex.replace(/\s+/g, "");
      for (let i = 0; i + 1 < compact.length; i += 2) {
        const code = Number.parseInt(compact.slice(i, i + 2), 16);
        if (code > 32) return true;
      }
    }
    if (tjArray !== undefined) {
      const parts = tjArray.matchAll(/\(([^)]*)\)|<([0-9A-Fa-f\s]+)>/g);
      for (const p of parts) {
        if (p[1] !== undefined && p[1].trim().length > 0) return true;
        if (p[2] !== undefined) {
          const compact = p[2].replace(/\s+/g, "");
          for (let i = 0; i + 1 < compact.length; i += 2) {
            const code = Number.parseInt(compact.slice(i, i + 2), 16);
            if (code > 32) return true;
          }
        }
      }
    }
  }
  return false;
}

function decodeLatin1(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

export function hasPdfMagicHeader(bytes: Uint8Array): boolean {
  if (bytes.byteLength < PDF_MAGIC.length) return false;
  const slice = bytes.subarray(0, Math.min(bytes.byteLength, HEADER_SCAN_BYTES));
  return decodeLatin1(slice).includes(PDF_MAGIC);
}

export function hasRawEncryptMarker(bytes: Uint8Array): boolean {
  if (bytes.byteLength === 0) return false;
  const start = Math.max(0, bytes.byteLength - TRAILER_SCAN_BYTES);
  const tailText = decodeLatin1(bytes.subarray(start));
  if (/\/Encrypt(?:\s+\d+\s+\d+\s+R|\s*<<)/.test(tailText)) {
    return true;
  }
  if (start > 0) {
    const headText = decodeLatin1(
      bytes.subarray(0, Math.min(bytes.byteLength, TRAILER_SCAN_BYTES)),
    );
    return /\/Encrypt(?:\s+\d+\s+\d+\s+R|\s*<<)/.test(headText);
  }
  return false;
}

export interface PrecheckResult {
  ok: boolean;
  kind: "valid" | "malformed" | "encrypted";
  hasPdfHeader: boolean;
  reason?: string;
}

export function precheckPdfBytes(bytes: Uint8Array): PrecheckResult {
  if (bytes.byteLength === 0) {
    return {
      ok: false,
      kind: "malformed",
      hasPdfHeader: false,
      reason: "Input buffer is empty (0 bytes).",
    };
  }

  const hasPdfHeader = hasPdfMagicHeader(bytes);
  if (!hasPdfHeader) {
    return {
      ok: false,
      kind: "malformed",
      hasPdfHeader: false,
      reason: "Missing %PDF- signature header within the first 1024 bytes.",
    };
  }

  return {
    ok: true,
    kind: "valid",
    hasPdfHeader: true,
  };
}

function readStreamContentText(stream: PDFRawStream): string {
  try {
    const filter = stream.dict.get(PDFName.of("Filter"));
    const decoded = filter ? decodePDFRawStream(stream).decode() : stream.contents;
    return decodeLatin1(decoded);
  } catch {
    return decodeLatin1(stream.contents);
  }
}

function extractPageContentText(pdfDoc: PDFDocument, contentsObj: unknown): string {
  const resolved = contentsObj instanceof PDFRef ? pdfDoc.context.lookup(contentsObj) : contentsObj;
  if (resolved instanceof PDFRawStream) {
    return readStreamContentText(resolved);
  }
  if (resolved instanceof PDFArray) {
    const parts: string[] = [];
    for (let i = 0; i < resolved.size(); i++) {
      const item = pdfDoc.context.lookup(resolved.get(i));
      if (item instanceof PDFRawStream) {
        parts.push(readStreamContentText(item));
      }
    }
    return parts.join("\n");
  }
  return "";
}

function inspectEncryption(pdfDoc: PDFDocument): {
  isEncrypted: boolean;
  accessibilityExtractionAllowed: boolean | null;
} {
  const encryptRefOrDict = pdfDoc.context.trailerInfo.Encrypt;
  const isEncrypted = pdfDoc.isEncrypted || Boolean(encryptRefOrDict);
  if (!isEncrypted) {
    return { isEncrypted: false, accessibilityExtractionAllowed: null };
  }

  let accessibilityExtractionAllowed: boolean | null = null;
  if (encryptRefOrDict) {
    const encryptDict = pdfDoc.context.lookup(encryptRefOrDict);
    if (encryptDict instanceof PDFDict) {
      const pObj = pdfDoc.context.lookup(encryptDict.get(PDFName.of("P")));
      if (pObj instanceof PDFNumber) {
        const permissions = pObj.asNumber();
        // ISO 32000-1 Table 22: bit 10 (1 << 9 = 512) permits accessibility extraction.
        accessibilityExtractionAllowed = (permissions & (1 << 9)) !== 0;
      }
    }
  }

  return { isEncrypted: true, accessibilityExtractionAllowed };
}

/** Looks for text inside Form XObjects, including nested ones. */
function formHasText(pdfDoc: PDFDocument, resources: unknown, seen: Set<PDFRawStream>): boolean {
  if (!(resources instanceof PDFDict)) return false;
  const xObjects = resources.lookupMaybe(PDFName.of("XObject"), PDFDict);
  if (!xObjects) return false;
  for (const [, ref] of xObjects.entries()) {
    const obj = pdfDoc.context.lookup(ref);
    if (!(obj instanceof PDFRawStream) || seen.has(obj) || seen.size > 500) continue;
    seen.add(obj);
    if (String(obj.dict.get(PDFName.of("Subtype"))) !== "/Form") continue;
    if (hasNonWhitespaceTextOperator(readStreamContentText(obj))) return true;
    if (formHasText(pdfDoc, pdfDoc.context.lookup(obj.dict.get(PDFName.of("Resources"))), seen)) return true;
  }
  return false;
}

function inspectScannedPages(pdfDoc: PDFDocument): {
  isScannedImageOnly: boolean;
  hasExtractableText: boolean;
  imageXObjectCount: number;
} {
  const pages = pdfDoc.getPages();
  if (pages.length === 0) {
    return {
      isScannedImageOnly: false,
      hasExtractableText: false,
      imageXObjectCount: 0,
    };
  }

  let imageXObjectCount = 0;
  let hasExtractableText = false;

  for (const page of pages) {
    const resources = page.node.Resources();
    if (resources instanceof PDFDict) {
      const xObjects = resources.lookupMaybe(PDFName.of("XObject"), PDFDict);
      if (xObjects) {
        for (const [, ref] of xObjects.entries()) {
          const obj = pdfDoc.context.lookup(ref);
          if (obj instanceof PDFRawStream) {
            const subtype = obj.dict.get(PDFName.of("Subtype"));
            if (
              subtype instanceof PDFName &&
              subtype.decodeText().replace(/^\//, "") === "Image"
            ) {
              imageXObjectCount++;
            }
          }
        }
      }
    }

    if (formHasText(pdfDoc, resources, new Set())) hasExtractableText = true;

    const contents = page.node.Contents();
    if (contents) {
      const streamText = extractPageContentText(pdfDoc, contents);
      if (hasNonWhitespaceTextOperator(streamText)) {
        hasExtractableText = true;
      }
    }
  }

  const isScannedImageOnly = imageXObjectCount > 0 && !hasExtractableText;
  return {
    isScannedImageOnly,
    hasExtractableText,
    imageXObjectCount,
  };
}

const MAX_SIG_WALK_DEPTH = 32;

function isSignatureValueDict(dict: PDFDict): boolean {
  const typeVal = dict.get(PDFName.of("Type"));
  if (
    typeVal instanceof PDFName &&
    typeVal.decodeText().replace(/^\//, "") === "Sig"
  ) {
    return true;
  }
  return Boolean(dict.get(PDFName.of("ByteRange")));
}

/**
 * Detects embedded cryptographic digital signatures in AcroForm /Sig fields,
 * page /Annots widgets, or catalog /Perms dictionaries without failing on empty signature boxes.
 */
export function inspectDigitalSignatures(pdfDoc: PDFDocument): boolean {
  const visited = new WeakSet<PDFDict>();

  const checkEntry = (raw: PDFObject | undefined, depth: number): boolean => {
    if (depth > MAX_SIG_WALK_DEPTH) return false;
    const obj = raw ? pdfDoc.context.lookup(raw) : undefined;
    if (!(obj instanceof PDFDict) || visited.has(obj)) return false;
    visited.add(obj);

    if (isSignatureValueDict(obj)) return true;

    const ft = obj.get(PDFName.of("FT"));
    if (ft instanceof PDFName && ft.decodeText().replace(/^\//, "") === "Sig") {
      const valRaw = obj.get(PDFName.of("V"));
      const valObj = valRaw ? pdfDoc.context.lookup(valRaw) : undefined;
      if (
        valObj instanceof PDFDict &&
        (isSignatureValueDict(valObj) ||
          Boolean(valObj.get(PDFName.of("Contents"))) ||
          Boolean(valObj.get(PDFName.of("SubFilter"))))
      ) {
        return true;
      }
    }

    const kids = obj.lookupMaybe(PDFName.of("Kids"), PDFArray);
    if (kids) {
      for (let i = 0; i < kids.size(); i++) {
        if (checkEntry(kids.get(i), depth + 1)) return true;
      }
    }
    return false;
  };

  const perms = pdfDoc.catalog.lookupMaybe(PDFName.of("Perms"), PDFDict);
  if (perms) {
    for (const [, ref] of perms.entries()) {
      const resolved = pdfDoc.context.lookup(ref);
      if (resolved instanceof PDFDict && isSignatureValueDict(resolved)) {
        return true;
      }
    }
  }

  const acroForm = pdfDoc.catalog.lookupMaybe(PDFName.of("AcroForm"), PDFDict);
  if (acroForm) {
    const fields = acroForm.lookupMaybe(PDFName.of("Fields"), PDFArray);
    if (fields) {
      for (let i = 0; i < fields.size(); i++) {
        if (checkEntry(fields.get(i), 0)) return true;
      }
    }
  }

  for (const page of pdfDoc.getPages()) {
    const annots = page.node.Annots();
    if (annots instanceof PDFArray) {
      for (let i = 0; i < annots.size(); i++) {
        if (checkEntry(annots.get(i), 0)) return true;
      }
    }
  }

  return false;
}

/**
 * Classifies an already-loaded PDFDocument for encryption, malformed page tree, and scanned/image-only edge cases.
 */
export function classifyLoadedPdf(
  pdfDoc: PDFDocument,
  hasPdfHeader = true,
): PdfPreflightClassification {
  const enc = inspectEncryption(pdfDoc);
  if (enc.isEncrypted) {
    return {
      kind: "encrypted",
      hasPdfHeader,
      isEncrypted: true,
      accessibilityExtractionAllowed: enc.accessibilityExtractionAllowed,
      isScannedImageOnly: false,
      hasExtractableText: false,
      imageXObjectCount: 0,
      hasDigitalSignature: false,
      quickFixSupported: false,
      reason:
        enc.accessibilityExtractionAllowed === false
          ? "PDF is encrypted with /Encrypt dictionary and restricts accessibility text extraction (P bit 10 = 0)."
          : "PDF is encrypted or password-protected (/Encrypt dictionary present).",
    };
  }

  let scan: ReturnType<typeof inspectScannedPages>;
  let hasDigitalSignature: boolean;
  try {
    scan = inspectScannedPages(pdfDoc);
    hasDigitalSignature = inspectDigitalSignatures(pdfDoc);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      kind: "malformed",
      hasPdfHeader,
      isEncrypted: false,
      accessibilityExtractionAllowed: null,
      isScannedImageOnly: false,
      hasExtractableText: false,
      imageXObjectCount: 0,
      hasDigitalSignature: false,
      quickFixSupported: false,
      reason: `Corrupted or incomplete PDF catalog/page tree (${detail}).`,
    };
  }

  if (scan.isScannedImageOnly) {
    return {
      kind: "scanned",
      hasPdfHeader,
      isEncrypted: false,
      accessibilityExtractionAllowed: null,
      isScannedImageOnly: true,
      hasExtractableText: false,
      imageXObjectCount: scan.imageXObjectCount,
      hasDigitalSignature,
      quickFixSupported: false,
      reason: `Detected ${scan.imageXObjectCount} raster /Image XObject(s) and zero extractable text operators.`,
    };
  }

  return {
    kind: "valid",
    hasPdfHeader,
    isEncrypted: false,
    accessibilityExtractionAllowed: null,
    isScannedImageOnly: false,
    hasExtractableText: scan.hasExtractableText,
    imageXObjectCount: scan.imageXObjectCount,
    hasDigitalSignature,
    quickFixSupported: true,
  };
}

/**
 * Runs full pre-audit classification on raw PDF bytes without throwing on corrupt or encrypted inputs.
 */
export async function classifyPdfBytes(
  bytes: Uint8Array,
): Promise<PdfPreflightClassification> {
  const precheck = precheckPdfBytes(bytes);
  if (!precheck.ok) {
    return {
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
  }

  try {
    const pdfDoc = await PDFDocument.load(bytes, {
      ignoreEncryption: true,
      updateMetadata: false,
    });
    return classifyLoadedPdf(pdfDoc, true);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (hasRawEncryptMarker(bytes) || /encrypt/i.test(message)) {
      return {
        kind: "encrypted",
        hasPdfHeader: true,
        isEncrypted: true,
        accessibilityExtractionAllowed: false,
        isScannedImageOnly: false,
        hasExtractableText: false,
        imageXObjectCount: 0,
        quickFixSupported: false,
        reason: `Encrypted PDF could not be unlocked for structural inspection (${message}).`,
      };
    }

    return {
      kind: "malformed",
      hasPdfHeader: true,
      isEncrypted: false,
      accessibilityExtractionAllowed: null,
      isScannedImageOnly: false,
      hasExtractableText: false,
      imageXObjectCount: 0,
      quickFixSupported: false,
      reason: `Corrupted or invalid PDF structure (${message}).`,
    };
  }
}
