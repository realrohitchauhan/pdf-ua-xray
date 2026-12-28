import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFObject,
  PDFRawStream,
  PDFRef,
} from "pdf-lib";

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

const STANDARD_14_NAMES = new Set([
  "Courier",
  "Courier-Bold",
  "Courier-Oblique",
  "Courier-BoldOblique",
  "Helvetica",
  "Helvetica-Bold",
  "Helvetica-Oblique",
  "Helvetica-BoldOblique",
  "Times-Roman",
  "Times-Bold",
  "Times-Italic",
  "Times-BoldItalic",
  "Symbol",
  "ZapfDingbats",
]);

const STANDARD_SIMPLE_ENCODINGS = new Set([
  "WinAnsiEncoding",
  "MacRomanEncoding",
  "StandardEncoding",
  "MacExpertEncoding",
]);

function readName(obj: unknown): string {
  if (obj instanceof PDFName) {
    return obj.decodeText().replace(/^\//, "");
  }
  return "";
}

function stripSubsetPrefix(baseFont: string): string {
  // PDF subset fonts use 6 uppercase letters + '+' prefix (e.g. ABCDEF+Inter-Regular)
  return baseFont.replace(/^[A-Z]{6}\+/, "");
}

function descriptorHasFontFile(
  pdfDoc: PDFDocument,
  descObj: PDFObject | undefined,
): boolean {
  const desc = descObj ? pdfDoc.context.lookup(descObj) : undefined;
  if (!(desc instanceof PDFDict)) return false;
  return Boolean(
    desc.get(PDFName.of("FontFile")) ||
      desc.get(PDFName.of("FontFile2")) ||
      desc.get(PDFName.of("FontFile3")),
  );
}

/**
 * Inspects all /Resources /Font dictionaries across every page in the PDF
 * for embedded font streams (/FontFile, /FontFile2, /FontFile3) and /ToUnicode CMaps.
 */
export function inspectDocumentFonts(pdfDoc: PDFDocument): FontAuditEntry[] {
  const entries: FontAuditEntry[] = [];
  const seenKeys = new Set<string>();

  const pages = pdfDoc.getPages();
  pages.forEach((page, pageIdx) => {
    const pageNum = pageIdx + 1;
    const resources = page.node.lookupMaybe(PDFName.of("Resources"), PDFDict);
    if (!resources) return;

    const fontDict = resources.lookupMaybe(PDFName.of("Font"), PDFDict);
    if (!fontDict) return;

    for (const [keyObj, valObj] of fontDict.entries()) {
      const resourceName = readName(keyObj) || "Unknown";
      const dedupeKey =
        valObj instanceof PDFRef
          ? `ref:${valObj.toString()}`
          : `p${pageNum}:${resourceName}`;

      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      const resolved = pdfDoc.context.lookup(valObj);
      if (!(resolved instanceof PDFDict)) continue;

      const subtype = readName(resolved.get(PDFName.of("Subtype"))) || "Unknown";
      const rawBaseFont = readName(resolved.get(PDFName.of("BaseFont"))) || resourceName;
      const baseFont = stripSubsetPrefix(rawBaseFont);
      const isStandard14 = STANDARD_14_NAMES.has(baseFont);

      let isEmbedded = false;
      if (subtype === "Type3") {
        // Type 3 fonts define glyph procedures inline in /CharProcs
        isEmbedded = Boolean(resolved.get(PDFName.of("CharProcs")));
      } else if (subtype === "Type0") {
        const descendants = resolved.lookupMaybe(PDFName.of("DescendantFonts"), PDFArray);
        if (descendants && descendants.size() > 0) {
          const cidFont = pdfDoc.context.lookup(descendants.get(0));
          if (cidFont instanceof PDFDict) {
            isEmbedded = descriptorHasFontFile(
              pdfDoc,
              cidFont.get(PDFName.of("FontDescriptor")),
            );
          }
        }
      } else {
        isEmbedded = descriptorHasFontFile(
          pdfDoc,
          resolved.get(PDFName.of("FontDescriptor")),
        );
      }

      const toUnicodeRaw = resolved.get(PDFName.of("ToUnicode"));
      const toUnicodeStream = toUnicodeRaw
        ? pdfDoc.context.lookup(toUnicodeRaw)
        : undefined;
      const hasToUnicode =
        toUnicodeStream instanceof PDFRawStream && toUnicodeStream.contents.length > 0;

      const encodingRaw = resolved.get(PDFName.of("Encoding"));
      const encodingResolved = encodingRaw
        ? pdfDoc.context.lookup(encodingRaw)
        : undefined;

      let hasExtractableEncoding = hasToUnicode;
      if (!hasExtractableEncoding && subtype !== "Type0" && subtype !== "Type3") {
        if (encodingResolved instanceof PDFName) {
          hasExtractableEncoding = STANDARD_SIMPLE_ENCODINGS.has(readName(encodingResolved));
        } else if (encodingResolved instanceof PDFDict) {
          const baseEnc = readName(encodingResolved.get(PDFName.of("BaseEncoding")));
          const hasDiff = Boolean(encodingResolved.get(PDFName.of("Differences")));
          // Standard base encoding without custom unmapped /Differences is extractable;
          // custom /Differences without /ToUnicode risks PUA/garbled glyphs.
          hasExtractableEncoding = STANDARD_SIMPLE_ENCODINGS.has(baseEnc) && !hasDiff;
        } else if (isStandard14 && baseFont !== "Symbol" && baseFont !== "ZapfDingbats") {
          hasExtractableEncoding = true;
        }
      }

      entries.push({
        name: resourceName,
        baseFont: rawBaseFont,
        subtype,
        page: pageNum,
        isStandard14,
        isEmbedded,
        hasToUnicode,
        hasExtractableEncoding,
      });
    }
  });

  return entries;
}
