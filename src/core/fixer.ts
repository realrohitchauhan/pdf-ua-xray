import {
  PDFArray,
  PDFBool,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFObject,
  PDFRef,
  PDFString,
} from "pdf-lib";
import { precheckPdfBytes } from "./classifier";
import type { QuickFixPayload } from "./types";

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

/**
 * Generates an uncompressed XMP metadata packet compatible with PDF/UA-1 (ISO 14289-1).
 */
export function buildXmpPacket(opts: {
  title: string;
  lang: string;
  pdfuaidPart: string;
  producer?: string;
}): string {
  const safeTitle = escapeXml(opts.title);
  const safeLang = escapeXml(opts.lang || "x-default");
  const safePart = escapeXml(opts.pdfuaidPart);
  const safeProducer = escapeXml(opts.producer || "PDF-UA X-Ray Client-Side Quick-Fix");
  const nowIso = new Date().toISOString();

  return `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description rdf:about=""
      xmlns:dc="http://purl.org/dc/elements/1.1/"
      xmlns:pdf="http://ns.adobe.com/pdf/1.3/"
      xmlns:xmp="http://ns.adobe.com/xap/1.0/"
      xmlns:pdfuaid="http://www.aiim.org/pdfua/ns/id/">
      <dc:title>
        <rdf:Alt>
          <rdf:li xml:lang="${safeLang}">${safeTitle}</rdf:li>
        </rdf:Alt>
      </dc:title>
      <dc:language>
        <rdf:Bag>
          <rdf:li>${safeLang}</rdf:li>
        </rdf:Bag>
      </dc:language>
      <pdf:Producer>${safeProducer}</pdf:Producer>
      <xmp:ModifyDate>${nowIso}</xmp:ModifyDate>
      <xmp:MetadataDate>${nowIso}</xmp:MetadataDate>
      <pdfuaid:part>${safePart}</pdfuaid:part>
    </rdf:Description>
  </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
}

function attachUncompressedXmp(pdfDoc: PDFDocument, xmpXml: string): void {
  const xmpBytes = new TextEncoder().encode(xmpXml);
  const metadataStream = pdfDoc.context.stream(xmpBytes, {
    Type: "Metadata",
    Subtype: "XML",
  });
  const metadataRef = pdfDoc.context.register(metadataStream);
  pdfDoc.catalog.set(PDFName.of("Metadata"), metadataRef);
}

/**
 * Traverses /StructTreeRoot in the exact same DFS order as auditor.ts
 * and patches /Alt text strings onto matching /Figure elements.
 */
const MAX_TREE_DEPTH = 256;

function patchFigureAltTexts(
  pdfDoc: PDFDocument,
  altTexts: Record<string, string>,
): void {
  const structRoot = pdfDoc.catalog.lookupMaybe(PDFName.of("StructTreeRoot"), PDFDict);
  if (!structRoot) return;

  const visited = new Set<string>();
  const visitedDicts = new WeakSet<PDFDict>();
  let nodeCounter = 0;

  const visit = (raw: PDFObject | undefined, depth: number): void => {
    if (depth > MAX_TREE_DEPTH) return;
    const objectNumber = raw instanceof PDFRef ? raw.objectNumber : undefined;
    if (raw instanceof PDFRef) {
      const key = raw.toString();
      if (visited.has(key)) return;
      visited.add(key);
    }

    const resolved = raw ? pdfDoc.context.lookup(raw) : undefined;
    if (!(resolved instanceof PDFDict)) return;
    if (visitedDicts.has(resolved)) return;
    visitedDicts.add(resolved);

    const sObj = resolved.get(PDFName.of("S"));
    if (!(sObj instanceof PDFName)) return;

    const id = `tag-${nodeCounter++}`;
    const roleName = sObj.decodeText().replace(/^\//, "");

    const kRaw = resolved.get(PDFName.of("K"));
    const kObj = kRaw ? pdfDoc.context.lookup(kRaw) : undefined;

    if (kObj instanceof PDFArray) {
      for (let i = 0; i < kObj.size(); i++) {
        visit(kObj.get(i), depth + 1);
      }
    } else if (kRaw instanceof PDFRef || kObj instanceof PDFDict) {
      visit(kRaw, depth + 1);
    }

    if (roleName === "Figure") {
      const byNodeId = altTexts[id];
      const byObjNum =
        objectNumber !== undefined ? altTexts[`obj:${objectNumber}`] : undefined;
      const candidate = (byObjNum ?? byNodeId ?? "").trim();
      if (candidate.length > 0) {
        resolved.set(PDFName.of("Alt"), PDFHexString.fromText(candidate));
      }
    }
  };

  const rootKRaw = structRoot.get(PDFName.of("K"));
  const rootKObj = rootKRaw ? pdfDoc.context.lookup(rootKRaw) : undefined;
  if (rootKObj instanceof PDFArray) {
    for (let i = 0; i < rootKObj.size(); i++) {
      visit(rootKObj.get(i), 0);
    }
  } else if (rootKRaw instanceof PDFRef || rootKObj instanceof PDFDict) {
    visit(rootKRaw, 0);
  }
}

/**
 * Applies client-side PDF/UA-1 metadata and Figure /Alt quick-fixes using pdf-lib.
 * Returns new PDF bytes without sending anything over the network.
 */
export async function applyQuickFix(
  sourceBytes: Uint8Array,
  payload: QuickFixPayload,
): Promise<Uint8Array> {
  const precheck = precheckPdfBytes(sourceBytes);
  if (!precheck.ok) {
    throw new Error(
      `Quick-Fix cannot patch malformed PDF (${precheck.reason ?? "invalid %PDF- header"}).`,
    );
  }

  const pdfDoc = await PDFDocument.load(sourceBytes, {
    ignoreEncryption: true,
    updateMetadata: false,
  });

  if (pdfDoc.isEncrypted || Boolean(pdfDoc.context.trailerInfo.Encrypt)) {
    throw new Error(
      "Quick-Fix is disabled for encrypted or password-protected PDFs (PDFUA-SEC-001).",
    );
  }

  const existingTitle = pdfDoc.getTitle()?.trim() ?? "";
  const nextTitle = payload.title !== undefined ? payload.title.trim() : existingTitle;

  const existingLangObj = pdfDoc.catalog.lookup(PDFName.of("Lang"));
  const existingLang =
    existingLangObj instanceof PDFString || existingLangObj instanceof PDFHexString
      ? existingLangObj.decodeText()
      : "";
  const nextLang = payload.lang !== undefined ? payload.lang.trim() : existingLang;

  if (nextTitle.length > 0) {
    pdfDoc.setTitle(nextTitle, {
      showInWindowTitleBar: payload.displayDocTitle ?? true,
    });
  }

  if (payload.displayDocTitle !== undefined) {
    let viewerPrefs = pdfDoc.catalog.lookupMaybe(
      PDFName.of("ViewerPreferences"),
      PDFDict,
    );
    if (!viewerPrefs) {
      viewerPrefs = pdfDoc.context.obj({});
      pdfDoc.catalog.set(PDFName.of("ViewerPreferences"), viewerPrefs);
    }
    viewerPrefs.set(
      PDFName.of("DisplayDocTitle"),
      payload.displayDocTitle ? PDFBool.True : PDFBool.False,
    );
  }

  if (nextLang.length > 0) {
    pdfDoc.catalog.set(PDFName.of("Lang"), PDFHexString.fromText(nextLang));
  }

  const desiredPart =
    payload.pdfuaidPart?.trim() || (payload.setPdfuaidPart1 ? "1" : "");
  if (desiredPart.length > 0) {
    const xmp = buildXmpPacket({
      title: nextTitle || "Untitled Document",
      lang: nextLang || "en-US",
      pdfuaidPart: desiredPart,
      producer: "PDF-UA X-Ray Client-Side Quick-Fix",
    });
    attachUncompressedXmp(pdfDoc, xmp);
  }

  if (payload.altTexts && Object.keys(payload.altTexts).length > 0) {
    patchFigureAltTexts(pdfDoc, payload.altTexts);
  }

  return pdfDoc.save({ useObjectStreams: false });
}
