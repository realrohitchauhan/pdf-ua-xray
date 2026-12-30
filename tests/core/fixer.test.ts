import { PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFString } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { auditPdfBytes } from "../../src/core/auditor";
import { applyQuickFix } from "../../src/core/fixer";

async function buildPdfWithFigure(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([600, 800]);
  page.drawText("Hello", { x: 40, y: 740, size: 12 });
  page.node.set(PDFName.of("Tabs"), PDFName.of("S"));

  const markInfo = pdfDoc.context.obj({ Marked: true });
  pdfDoc.catalog.set(PDFName.of("MarkInfo"), markInfo);

  const structRootRef = pdfDoc.context.nextRef();
  const docRef = pdfDoc.context.nextRef();
  const figRef = pdfDoc.context.nextRef();

  pdfDoc.context.assign(
    structRootRef,
    pdfDoc.context.obj({
      Type: PDFName.of("StructTreeRoot"),
      K: [docRef],
    }),
  );
  pdfDoc.context.assign(
    docRef,
    pdfDoc.context.obj({
      Type: PDFName.of("StructElem"),
      S: PDFName.of("Document"),
      P: structRootRef,
      K: [figRef],
    }),
  );
  pdfDoc.context.assign(
    figRef,
    pdfDoc.context.obj({
      Type: PDFName.of("StructElem"),
      S: PDFName.of("Figure"),
      P: docRef,
      Pg: page.ref,
    }),
  );
  pdfDoc.catalog.set(PDFName.of("StructTreeRoot"), structRootRef);

  return pdfDoc.save({ useObjectStreams: false });
}

describe("applyQuickFix — /Alt and /Lang encoding round-trip", () => {
  it("round-trips Unicode, parentheses, and backslashes in /Alt and /Lang", async () => {
    const sourceBytes = await buildPdfWithFigure();
    const initialReport = await auditPdfBytes(sourceBytes, "roundtrip.pdf");
    const figNode = initialReport.flatReadingOrder.find((n) => n.type === "Figure");
    expect(figNode).toBeDefined();

    const complexAlt = "Chart (Q1\\Q2) — 日本語 €100 unbalanced ) paren \\ end";
    const complexLang = "en-US (x-test\\1) — café";

    const patchedBytes = await applyQuickFix(sourceBytes, {
      title: "Roundtrip Test",
      lang: complexLang,
      altTexts: {
        [figNode!.id]: complexAlt,
      },
    });

    const reloaded = await PDFDocument.load(patchedBytes);
    const langObj = reloaded.catalog.lookup(PDFName.of("Lang"));
    expect(
      langObj instanceof PDFString || langObj instanceof PDFHexString,
    ).toBe(true);
    const decodedLang =
      langObj instanceof PDFString || langObj instanceof PDFHexString
        ? langObj.decodeText()
        : "";
    expect(decodedLang).toBe(complexLang);

    const reportAfter = await auditPdfBytes(patchedBytes, "roundtrip.pdf");
    const patchedFig = reportAfter.flatReadingOrder.find((n) => n.type === "Figure");
    expect(patchedFig?.alt).toBe(complexAlt);
    expect(reportAfter.metadata.lang).toBe(complexLang);
  });
});

describe("applyQuickFix — XMP metadata merging", () => {
  it("merges pdfuaid:part=1, dc:title, and dc:language into existing XMP without dropping existing fields", async () => {
    const pdfDoc = await PDFDocument.create();
    pdfDoc.addPage([600, 800]);
    const existingXmp = `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description rdf:about=""
      xmlns:dc="http://purl.org/dc/elements/1.1/"
      xmlns:pdf="http://ns.adobe.com/pdf/1.3/"
      xmlns:xmp="http://ns.adobe.com/xap/1.0/"
      xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/"
      xmlns:acme="https://example.com/ns/">
      <dc:creator>
        <rdf:Seq>
          <rdf:li>Ada Lovelace</rdf:li>
        </rdf:Seq>
      </dc:creator>
      <dc:description>
        <rdf:Alt>
          <rdf:li xml:lang="x-default">Original description</rdf:li>
        </rdf:Alt>
      </dc:description>
      <pdf:Keywords>accessibility, pdfua</pdf:Keywords>
      <xmp:CreatorTool>InDesign 2026</xmp:CreatorTool>
      <xmp:CreateDate>2026-01-01T00:00:00Z</xmp:CreateDate>
      <pdfaid:part>2</pdfaid:part>
      <acme:docId>DOC-42</acme:docId>
    </rdf:Description>
  </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;

    const metaStream = pdfDoc.context.stream(new TextEncoder().encode(existingXmp), {
      Type: "Metadata",
      Subtype: "XML",
    });
    pdfDoc.catalog.set(PDFName.of("Metadata"), pdfDoc.context.register(metaStream));
    const sourceBytes = await pdfDoc.save({ useObjectStreams: false });

    const patchedBytes = await applyQuickFix(sourceBytes, {
      title: "Updated Title",
      lang: "en-US",
      setPdfuaidPart1: true,
    });

    const reportAfter = await auditPdfBytes(patchedBytes, "merged-xmp.pdf");
    expect(reportAfter.metadata.pdfuaidPart).toBe("1");
    expect(reportAfter.metadata.xmpTitle).toBe("Updated Title");

    const reloaded = await PDFDocument.load(patchedBytes);
    const metaRef = reloaded.catalog.get(PDFName.of("Metadata"));
    const metaObj = metaRef ? reloaded.context.lookup(metaRef) : undefined;
    expect(metaObj instanceof PDFRawStream).toBe(true);
    const mergedXmp =
      metaObj instanceof PDFRawStream
        ? new TextDecoder("utf-8").decode(metaObj.contents)
        : "";

    expect(mergedXmp).toContain("Ada Lovelace");
    expect(mergedXmp).toContain("Original description");
    expect(mergedXmp).toContain("accessibility, pdfua");
    expect(mergedXmp).toContain("InDesign 2026");
    expect(mergedXmp).toContain("2026-01-01T00:00:00Z");
    expect(mergedXmp).toContain("<pdfaid:part>2</pdfaid:part>");
    expect(mergedXmp).toContain("<acme:docId>DOC-42</acme:docId>");
    expect(mergedXmp).toContain('xmlns:acme="https://example.com/ns/"');
    expect(mergedXmp).toContain("http://www.aiim.org/pdfua/ns/id/");
  });
});
