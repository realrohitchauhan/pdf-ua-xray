import { PDFDocument, PDFHexString, PDFName, PDFString } from "pdf-lib";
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
