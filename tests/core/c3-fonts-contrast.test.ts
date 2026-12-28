import {
  PDFBool,
  PDFDocument,
  PDFName,
  PDFString,
  StandardFonts,
} from "pdf-lib";
import { describe, expect, it } from "vitest";
import { auditPdfBytes } from "../../src/core/auditor";
import {
  sampleMultiPageContrast,
  samplePixelBufferContrast,
  type CanvasTextItem,
} from "../../src/core/contrast";
import { buildXmpPacket } from "../../src/core/fixer";

const MESSAGE_FORMAT = /^\[[A-Z0-9-]+\] — .+\. Expected: .+\. Fix: .+\.$/;

async function createTaggedBaseDoc() {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([200, 100]);
  pdfDoc.setTitle("C3 Font & Contrast Test", { showInWindowTitleBar: true });
  pdfDoc.catalog.set(PDFName.of("Lang"), PDFString.of("en-US"));
  pdfDoc.catalog.set(
    PDFName.of("MarkInfo"),
    pdfDoc.context.obj({ Marked: PDFBool.True }),
  );
  const xmp = buildXmpPacket({
    title: "C3 Font & Contrast Test",
    lang: "en-US",
    pdfuaidPart: "1",
  });
  pdfDoc.catalog.set(
    PDFName.of("Metadata"),
    pdfDoc.context.register(
      pdfDoc.context.stream(new TextEncoder().encode(xmp), {
        Type: "Metadata",
        Subtype: "XML",
      }),
    ),
  );
  const structRootRef = pdfDoc.context.register(
    pdfDoc.context.obj({ Type: PDFName.of("StructTreeRoot") }),
  );
  pdfDoc.catalog.set(PDFName.of("StructTreeRoot"), structRootRef);
  return { pdfDoc, page };
}

function makePixelBuffer(
  width: number,
  height: number,
  bgPainter: (x: number, y: number) => [number, number, number],
  fgRect: { x0: number; y0: number; x1: number; y1: number; rgb: [number, number, number] },
): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const inFg =
        x >= fgRect.x0 &&
        x <= fgRect.x1 &&
        y >= fgRect.y0 &&
        y <= fgRect.y1 &&
        (x + y) % 2 === 0;
      const [r, g, b] = inFg ? fgRect.rgb : bgPainter(x, y);
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }
  }
  return data;
}

describe("C3 Font Embedding, /ToUnicode & Contrast Hardening", () => {
  it("fails unembedded custom fonts and missing /ToUnicode CMaps, and passes when embedded with /ToUnicode", async () => {
    const failCtx = await createTaggedBaseDoc();
    const unembeddedCidRef = failCtx.pdfDoc.context.register(
      failCtx.pdfDoc.context.obj({
        Type: PDFName.of("Font"),
        Subtype: PDFName.of("CIDFontType2"),
        BaseFont: PDFName.of("CustomSans"),
        FontDescriptor: failCtx.pdfDoc.context.register(
          failCtx.pdfDoc.context.obj({
            Type: PDFName.of("FontDescriptor"),
            FontName: PDFName.of("CustomSans"),
          }),
        ),
      }),
    );
    const unembeddedType0Ref = failCtx.pdfDoc.context.register(
      failCtx.pdfDoc.context.obj({
        Type: PDFName.of("Font"),
        Subtype: PDFName.of("Type0"),
        BaseFont: PDFName.of("CustomSans"),
        Encoding: PDFName.of("Identity-H"),
        DescendantFonts: failCtx.pdfDoc.context.obj([unembeddedCidRef]),
      }),
    );
    failCtx.page.node.set(
      PDFName.of("Resources"),
      failCtx.pdfDoc.context.obj({
        Font: failCtx.pdfDoc.context.obj({ F1: unembeddedType0Ref }),
      }),
    );

    const failReport = await auditPdfBytes(await failCtx.pdfDoc.save({ useObjectStreams: false }));
    const fontFail = failReport.issues.find((i) => i.ruleId === "PDFUA-FONT-001");
    const unicodeFail = failReport.issues.find((i) => i.ruleId === "PDFUA-FONT-002");
    expect(fontFail?.severity).toBe("fail");
    expect(fontFail?.message).toMatch(MESSAGE_FORMAT);
    expect(unicodeFail?.severity).toBe("fail");
    expect(unicodeFail?.message).toMatch(MESSAGE_FORMAT);

    // Pass case: embedded /FontFile2 + /ToUnicode stream
    const passCtx = await createTaggedBaseDoc();
    const fontStreamRef = passCtx.pdfDoc.context.register(
      passCtx.pdfDoc.context.stream(new Uint8Array([1, 2, 3, 4])),
    );
    const toUnicodeRef = passCtx.pdfDoc.context.register(
      passCtx.pdfDoc.context.stream(new TextEncoder().encode("/CIDInit /ProcSet findresource begin")),
    );
    const okCidRef = passCtx.pdfDoc.context.register(
      passCtx.pdfDoc.context.obj({
        Type: PDFName.of("Font"),
        Subtype: PDFName.of("CIDFontType2"),
        BaseFont: PDFName.of("ABCDEF+CustomSans"),
        FontDescriptor: passCtx.pdfDoc.context.register(
          passCtx.pdfDoc.context.obj({
            Type: PDFName.of("FontDescriptor"),
            FontName: PDFName.of("ABCDEF+CustomSans"),
            FontFile2: fontStreamRef,
          }),
        ),
      }),
    );
    const okType0Ref = passCtx.pdfDoc.context.register(
      passCtx.pdfDoc.context.obj({
        Type: PDFName.of("Font"),
        Subtype: PDFName.of("Type0"),
        BaseFont: PDFName.of("ABCDEF+CustomSans"),
        Encoding: PDFName.of("Identity-H"),
        DescendantFonts: passCtx.pdfDoc.context.obj([okCidRef]),
        ToUnicode: toUnicodeRef,
      }),
    );
    passCtx.page.node.set(
      PDFName.of("Resources"),
      passCtx.pdfDoc.context.obj({
        Font: passCtx.pdfDoc.context.obj({ F1: okType0Ref }),
      }),
    );

    const passReport = await auditPdfBytes(await passCtx.pdfDoc.save({ useObjectStreams: false }));
    expect(passReport.issues.find((i) => i.ruleId === "PDFUA-FONT-001")?.severity).toBe("pass");
    expect(passReport.issues.find((i) => i.ruleId === "PDFUA-FONT-002")?.severity).toBe("pass");
  });

  it("warns on unembedded Standard 14 fonts and flags custom /Differences without /ToUnicode", async () => {
    const ctx = await createTaggedBaseDoc();
    await ctx.pdfDoc.embedFont(StandardFonts.Helvetica);

    const diffFontRef = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.obj({
        Type: PDFName.of("Font"),
        Subtype: PDFName.of("Type1"),
        BaseFont: PDFName.of("Helvetica"),
        Encoding: ctx.pdfDoc.context.obj({
          Type: PDFName.of("Encoding"),
          BaseEncoding: PDFName.of("WinAnsiEncoding"),
          Differences: ctx.pdfDoc.context.obj([128, PDFName.of("Euro")]),
        }),
      }),
    );
    ctx.page.node.set(
      PDFName.of("Resources"),
      ctx.pdfDoc.context.obj({
        Font: ctx.pdfDoc.context.obj({ F1: diffFontRef }),
      }),
    );

    const report = await auditPdfBytes(await ctx.pdfDoc.save({ useObjectStreams: false }));
    expect(report.issues.find((i) => i.ruleId === "PDFUA-FONT-001")?.severity).toBe("warn");
    expect(report.issues.find((i) => i.ruleId === "PDFUA-FONT-002")?.severity).toBe("fail");
  });

  it("flags low contrast on uniform background with high confidence and emits low-confidence advisory on complex backgrounds", () => {
    const width = 200;
    const height = 100;
    const textItems: CanvasTextItem[] = [
      {
        str: "Contrast Sample Text",
        transform: [10, 0, 0, 10, 20, 40],
        width: 120,
        height: 12,
      },
    ];

    // 1. Uniform white background with light gray text -> fail, confidence: high
    const uniformBuf = makePixelBuffer(
      width,
      height,
      () => [255, 255, 255],
      { x0: 20, y0: 48, x1: 140, y1: 60, rgb: [160, 160, 160] },
    );
    const uniformIssues = samplePixelBufferContrast(
      uniformBuf,
      width,
      height,
      textItems,
      width,
      height,
      1,
    );
    expect(uniformIssues).toHaveLength(1);
    expect(uniformIssues[0].severity).toBe("fail");
    expect(uniformIssues[0].contrast?.confidence).toBe("high");
    expect(uniformIssues[0].message).toMatch(MESSAGE_FORMAT);

    // 2. High-variance striped/gradient background with borderline passing foreground -> warn + low confidence advisory
    const complexBuf = makePixelBuffer(
      width,
      height,
      (x) => (x % 5 < 3 ? [250, 250, 250] : [140, 140, 140]),
      { x0: 40, y0: 50, x1: 110, y1: 58, rgb: [105, 105, 105] },
    );
    const complexIssues = samplePixelBufferContrast(
      complexBuf,
      width,
      height,
      textItems,
      width,
      height,
      1,
    );
    expect(complexIssues).toHaveLength(1);
    expect(complexIssues[0].severity).toBe("warn");
    expect(complexIssues[0].contrast?.confidence).toBe("low");
    expect(complexIssues[0].contrast?.advisory).toContain("high-variance");
    expect((complexIssues[0].contrast?.bgVariance ?? 0) > 25).toBe(true);
  });

  it("aggregates multi-page contrast results via sampleMultiPageContrast", async () => {
    const width = 200;
    const height = 100;
    const textItems: CanvasTextItem[] = [
      { str: "Page text sample", transform: [10, 0, 0, 10, 20, 40], width: 120, height: 12 },
    ];
    const failBuf = makePixelBuffer(
      width,
      height,
      () => [255, 255, 255],
      { x0: 20, y0: 48, x1: 140, y1: 60, rgb: [165, 165, 165] },
    );
    const complexBuf = makePixelBuffer(
      width,
      height,
      (x) => (x % 5 < 3 ? [250, 250, 250] : [140, 140, 140]),
      { x0: 40, y0: 50, x1: 110, y1: 58, rgb: [105, 105, 105] },
    );

    const result = await sampleMultiPageContrast([
      {
        pageNumber: 1,
        pageWidthPt: width,
        pageHeightPt: height,
        textItems,
        getPixelBuffer: async () => ({ data: failBuf, width, height }),
      },
      {
        pageNumber: 2,
        pageWidthPt: width,
        pageHeightPt: height,
        textItems,
        getPixelBuffer: async () => ({ data: complexBuf, width, height }),
      },
    ]);

    expect(result.pagesChecked).toBe(2);
    expect(result.issues).toHaveLength(2);
    expect(result.lowConfidenceCount).toBe(1);
  });
});
