import {
  PDFBool,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFString,
  StandardFonts,
} from "pdf-lib";
import { describe, expect, it } from "vitest";
import { auditPdfBytes } from "../../src/core/auditor";
import { buildXmpPacket } from "../../src/core/fixer";

const MESSAGE_FORMAT = /^\[[A-Z0-9-]+\] — .+\. Expected: .+\. Fix: .+\.$/;

async function createBaseTaggedPdf(opts?: {
  lang?: string;
  title?: string;
  displayDocTitle?: boolean;
  tabs?: "S" | "R" | null;
}) {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595.28, 841.89]);

  if (opts?.tabs !== null) {
    page.node.set(PDFName.of("Tabs"), PDFName.of(opts?.tabs ?? "S"));
  }

  const title = opts?.title ?? "Synthetic Test Document";
  const lang = opts?.lang ?? "en-US";

  if (title) {
    pdfDoc.setTitle(title, { showInWindowTitleBar: opts?.displayDocTitle ?? true });
  }
  if (opts?.displayDocTitle !== undefined) {
    pdfDoc.catalog.set(
      PDFName.of("ViewerPreferences"),
      pdfDoc.context.obj({ DisplayDocTitle: opts.displayDocTitle ? PDFBool.True : PDFBool.False }),
    );
  }
  if (lang) {
    pdfDoc.catalog.set(PDFName.of("Lang"), PDFString.of(lang));
  }
  pdfDoc.catalog.set(
    PDFName.of("MarkInfo"),
    pdfDoc.context.obj({ Marked: PDFBool.True }),
  );

  const xmp = buildXmpPacket({
    title: title || "Untitled",
    lang: lang || "en-US",
    pdfuaidPart: "1",
  });
  const xmpStream = pdfDoc.context.stream(new TextEncoder().encode(xmp), {
    Type: "Metadata",
    Subtype: "XML",
  });
  pdfDoc.catalog.set(PDFName.of("Metadata"), pdfDoc.context.register(xmpStream));

  const structRootDict = pdfDoc.context.obj({ Type: PDFName.of("StructTreeRoot") });
  const structRootRef = pdfDoc.context.register(structRootDict);
  pdfDoc.catalog.set(PDFName.of("StructTreeRoot"), structRootRef);

  const docDict = pdfDoc.context.obj({
    Type: PDFName.of("StructElem"),
    S: PDFName.of("Document"),
    P: structRootRef,
    Pg: page.ref,
  });
  const docRef = pdfDoc.context.register(docDict);
  structRootDict.set(PDFName.of("K"), docRef);

  return { pdfDoc, page, structRootDict, structRootRef, docDict, docRef };
}

describe("C2 Deep PDF/UA Rule Checks", () => {
  it("resolves MCID and MCR bounding boxes + text when /A /BBox is absent and detects orphan text", async () => {
    // Pass case: all text inside BDC/EMC
    const passCtx = await createBaseTaggedPdf();
    const font = await passCtx.pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontName = passCtx.page.node.newFontDictionary("F1", font.ref);

    const cleanStream = passCtx.pdfDoc.context.stream(
      [
        `/H1 <</MCID 0>> BDC`,
        `BT /${fontName.decodeText().replace(/^\//, "")} 18 Tf 50 760 Td (Main Heading) Tj ET`,
        `EMC`,
        `/P <</MCID 1>> BDC`,
        `BT /${fontName.decodeText().replace(/^\//, "")} 11 Tf 50 720 Td (Body paragraph) Tj ET`,
        `EMC`,
      ].join("\n"),
    );
    passCtx.page.node.set(PDFName.of("Contents"), passCtx.pdfDoc.context.register(cleanStream));

    const h1Ref = passCtx.pdfDoc.context.register(
      passCtx.pdfDoc.context.obj({
        Type: PDFName.of("StructElem"),
        S: PDFName.of("H1"),
        P: passCtx.docRef,
        Pg: passCtx.page.ref,
        K: PDFNumber.of(0),
      }),
    );
    const pRef = passCtx.pdfDoc.context.register(
      passCtx.pdfDoc.context.obj({
        Type: PDFName.of("StructElem"),
        S: PDFName.of("P"),
        P: passCtx.docRef,
        Pg: passCtx.page.ref,
        K: passCtx.pdfDoc.context.obj({
          Type: PDFName.of("MCR"),
          Pg: passCtx.page.ref,
          MCID: PDFNumber.of(1),
        }),
      }),
    );
    passCtx.docDict.set(PDFName.of("K"), passCtx.pdfDoc.context.obj([h1Ref, pRef]));

    const passReport = await auditPdfBytes(await passCtx.pdfDoc.save({ useObjectStreams: false }));
    expect(passReport.flatReadingOrder).toHaveLength(2);
    expect(passReport.flatReadingOrder[0].bbox).toBeDefined();
    expect(passReport.flatReadingOrder[0].textPreview).toContain("Main Heading");
    expect(passReport.flatReadingOrder[1].bbox).toBeDefined();
    expect(passReport.flatReadingOrder[1].textPreview).toContain("Body paragraph");
    expect(
      passReport.issues.find((i) => i.ruleId === "PDFUA-TAG-002")?.severity,
    ).toBe("pass");

    // Fail case: add untagged orphan text outside BDC/EMC
    const orphanStream = passCtx.pdfDoc.context.stream(
      [
        `/H1 <</MCID 0>> BDC`,
        `BT /${fontName.decodeText().replace(/^\//, "")} 18 Tf 50 760 Td (Main Heading) Tj ET`,
        `EMC`,
        `BT /${fontName.decodeText().replace(/^\//, "")} 10 Tf 50 680 Td (Orphan untagged text) Tj ET`,
      ].join("\n"),
    );
    passCtx.page.node.set(PDFName.of("Contents"), passCtx.pdfDoc.context.register(orphanStream));
    const failReport = await auditPdfBytes(await passCtx.pdfDoc.save({ useObjectStreams: false }));
    const orphanIssue = failReport.issues.find((i) => i.ruleId === "PDFUA-TAG-002");
    expect(orphanIssue?.severity).toBe("fail");
    expect(orphanIssue?.message).toMatch(MESSAGE_FORMAT);
  });

  it("flags reading order anomalies when tag tree order contradicts visual top-to-bottom order", async () => {
    const ctx = await createBaseTaggedPdf();
    const bottomPRef = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.obj({
        Type: PDFName.of("StructElem"),
        S: PDFName.of("P"),
        P: ctx.docRef,
        Pg: ctx.page.ref,
        ActualText: PDFString.of("Footer note"),
        A: ctx.pdfDoc.context.obj({
          O: PDFName.of("Layout"),
          BBox: ctx.pdfDoc.context.obj([50, 80, 300, 100]),
        }),
      }),
    );
    const topH1Ref = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.obj({
        Type: PDFName.of("StructElem"),
        S: PDFName.of("H1"),
        P: ctx.docRef,
        Pg: ctx.page.ref,
        ActualText: PDFString.of("Top Title"),
        A: ctx.pdfDoc.context.obj({
          O: PDFName.of("Layout"),
          BBox: ctx.pdfDoc.context.obj([50, 740, 300, 770]),
        }),
      }),
    );
    ctx.docDict.set(PDFName.of("K"), ctx.pdfDoc.context.obj([bottomPRef, topH1Ref]));

    const report = await auditPdfBytes(await ctx.pdfDoc.save({ useObjectStreams: false }));
    const orderIssue = report.issues.find((i) => i.ruleId === "PDFUA-ORDER-001");
    expect(orderIssue?.severity).toBe("warn");
    expect(orderIssue?.message).toMatch(MESSAGE_FORMAT);
  });

  it("checks page /Tabs /S (pass and fail)", async () => {
    const failCtx = await createBaseTaggedPdf({ tabs: null });
    const failReport = await auditPdfBytes(await failCtx.pdfDoc.save({ useObjectStreams: false }));
    const tabsFail = failReport.issues.find((i) => i.ruleId === "PDFUA-TABS-001");
    expect(tabsFail?.severity).toBe("fail");
    expect(tabsFail?.message).toMatch(MESSAGE_FORMAT);

    const passCtx = await createBaseTaggedPdf({ tabs: "S" });
    const passReport = await auditPdfBytes(await passCtx.pdfDoc.save({ useObjectStreams: false }));
    expect(passReport.issues.find((i) => i.ruleId === "PDFUA-TABS-001")?.severity).toBe("pass");
  });

  it("validates /TH /Scope attributes (PDFUA-TBL-003)", async () => {
    const ctx = await createBaseTaggedPdf();
    const tblRef = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.obj({ Type: PDFName.of("StructElem"), S: PDFName.of("Table"), P: ctx.docRef, Pg: ctx.page.ref }),
    );
    const trRef = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.obj({ Type: PDFName.of("StructElem"), S: PDFName.of("TR"), P: tblRef, Pg: ctx.page.ref }),
    );
    const thNoScopeRef = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.obj({
        Type: PDFName.of("StructElem"),
        S: PDFName.of("TH"),
        P: trRef,
        Pg: ctx.page.ref,
        ActualText: PDFString.of("Header"),
      }),
    );
    (ctx.pdfDoc.context.lookup(trRef) as typeof ctx.docDict).set(
      PDFName.of("K"),
      ctx.pdfDoc.context.obj([thNoScopeRef]),
    );
    (ctx.pdfDoc.context.lookup(tblRef) as typeof ctx.docDict).set(
      PDFName.of("K"),
      ctx.pdfDoc.context.obj([trRef]),
    );
    ctx.docDict.set(PDFName.of("K"), ctx.pdfDoc.context.obj([tblRef]));

    const failReport = await auditPdfBytes(await ctx.pdfDoc.save({ useObjectStreams: false }));
    expect(failReport.issues.find((i) => i.ruleId === "PDFUA-TBL-003")?.severity).toBe("fail");

    // Now add /Scope /Column
    (ctx.pdfDoc.context.lookup(thNoScopeRef) as typeof ctx.docDict).set(
      PDFName.of("A"),
      ctx.pdfDoc.context.obj({ O: PDFName.of("Table"), Scope: PDFName.of("Column") }),
    );
    const passReport = await auditPdfBytes(await ctx.pdfDoc.save({ useObjectStreams: false }));
    expect(passReport.issues.find((i) => i.ruleId === "PDFUA-TBL-003")?.severity).toBe("pass");
  });

  it("validates /L -> /LI -> /Lbl|/LBody list nesting (PDFUA-LIST-001)", async () => {
    const ctx = await createBaseTaggedPdf();
    const listRef = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.obj({ Type: PDFName.of("StructElem"), S: PDFName.of("L"), P: ctx.docRef, Pg: ctx.page.ref }),
    );
    const badChildRef = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.obj({ Type: PDFName.of("StructElem"), S: PDFName.of("P"), P: listRef, Pg: ctx.page.ref }),
    );
    (ctx.pdfDoc.context.lookup(listRef) as typeof ctx.docDict).set(
      PDFName.of("K"),
      ctx.pdfDoc.context.obj([badChildRef]),
    );
    ctx.docDict.set(PDFName.of("K"), ctx.pdfDoc.context.obj([listRef]));

    const failReport = await auditPdfBytes(await ctx.pdfDoc.save({ useObjectStreams: false }));
    expect(failReport.issues.find((i) => i.ruleId === "PDFUA-LIST-001")?.severity).toBe("fail");

    // Replace with valid /LI -> (/Lbl, /LBody)
    const liRef = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.obj({ Type: PDFName.of("StructElem"), S: PDFName.of("LI"), P: listRef, Pg: ctx.page.ref }),
    );
    const lblRef = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.obj({ Type: PDFName.of("StructElem"), S: PDFName.of("Lbl"), P: liRef, Pg: ctx.page.ref, ActualText: PDFString.of("1.") }),
    );
    const lbodyRef = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.obj({ Type: PDFName.of("StructElem"), S: PDFName.of("LBody"), P: liRef, Pg: ctx.page.ref, ActualText: PDFString.of("Item") }),
    );
    (ctx.pdfDoc.context.lookup(liRef) as typeof ctx.docDict).set(
      PDFName.of("K"),
      ctx.pdfDoc.context.obj([lblRef, lbodyRef]),
    );
    (ctx.pdfDoc.context.lookup(listRef) as typeof ctx.docDict).set(
      PDFName.of("K"),
      ctx.pdfDoc.context.obj([liRef]),
    );

    const passReport = await auditPdfBytes(await ctx.pdfDoc.save({ useObjectStreams: false }));
    expect(passReport.issues.find((i) => i.ruleId === "PDFUA-LIST-001")?.severity).toBe("pass");
  });

  it("validates span-level /Lang overrides (PDFUA-LANG-002) and DisplayDocTitle (PDFUA-TITLE-001)", async () => {
    const ctx = await createBaseTaggedPdf({ displayDocTitle: false });
    const spanRef = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.obj({
        Type: PDFName.of("StructElem"),
        S: PDFName.of("Span"),
        P: ctx.docRef,
        Pg: ctx.page.ref,
        Lang: PDFString.of("not_valid_lang"),
        ActualText: PDFString.of("Bonjour"),
      }),
    );
    ctx.docDict.set(PDFName.of("K"), ctx.pdfDoc.context.obj([spanRef]));

    const failReport = await auditPdfBytes(await ctx.pdfDoc.save({ useObjectStreams: false }));
    expect(failReport.issues.find((i) => i.ruleId === "PDFUA-LANG-002")?.severity).toBe("fail");
    expect(failReport.issues.find((i) => i.ruleId === "PDFUA-TITLE-001")?.severity).toBe("fail");

    // Fix /Lang override and DisplayDocTitle
    (ctx.pdfDoc.context.lookup(spanRef) as typeof ctx.docDict).set(
      PDFName.of("Lang"),
      PDFString.of("fr-FR"),
    );
    ctx.pdfDoc.catalog.set(
      PDFName.of("ViewerPreferences"),
      ctx.pdfDoc.context.obj({ DisplayDocTitle: PDFBool.True }),
    );
    const passReport = await auditPdfBytes(await ctx.pdfDoc.save({ useObjectStreams: false }));
    expect(passReport.issues.find((i) => i.ruleId === "PDFUA-LANG-002")?.severity).toBe("pass");
    expect(passReport.issues.find((i) => i.ruleId === "PDFUA-TITLE-001")?.severity).toBe("pass");
  });

  it("validates font embedding (PDFUA-FONT-001) and /ToUnicode CMap (PDFUA-FONT-002)", async () => {
    // Fail case: custom Type0 Identity-H font missing /FontFile2 and /ToUnicode
    const failCtx = await createBaseTaggedPdf();
    const cidFontRef = failCtx.pdfDoc.context.register(
      failCtx.pdfDoc.context.obj({
        Type: PDFName.of("Font"),
        Subtype: PDFName.of("CIDFontType2"),
        BaseFont: PDFName.of("CustomUnembedded"),
        FontDescriptor: failCtx.pdfDoc.context.register(
          failCtx.pdfDoc.context.obj({
            Type: PDFName.of("FontDescriptor"),
            FontName: PDFName.of("CustomUnembedded"),
          }),
        ),
      }),
    );
    const type0Ref = failCtx.pdfDoc.context.register(
      failCtx.pdfDoc.context.obj({
        Type: PDFName.of("Font"),
        Subtype: PDFName.of("Type0"),
        BaseFont: PDFName.of("CustomUnembedded"),
        Encoding: PDFName.of("Identity-H"),
        DescendantFonts: failCtx.pdfDoc.context.obj([cidFontRef]),
      }),
    );
    failCtx.page.node.set(
      PDFName.of("Resources"),
      failCtx.pdfDoc.context.obj({
        Font: failCtx.pdfDoc.context.obj({ F1: type0Ref }),
      }),
    );

    const failReport = await auditPdfBytes(await failCtx.pdfDoc.save({ useObjectStreams: false }));
    expect(failReport.issues.find((i) => i.ruleId === "PDFUA-FONT-001")?.severity).toBe("fail");
    expect(failReport.issues.find((i) => i.ruleId === "PDFUA-FONT-002")?.severity).toBe("fail");

    // Pass case: add /FontFile2 stream and /ToUnicode CMap stream
    const passCtx = await createBaseTaggedPdf();
    const fontStreamRef = passCtx.pdfDoc.context.register(
      passCtx.pdfDoc.context.stream(new Uint8Array([0, 1, 2, 3])),
    );
    const toUnicodeRef = passCtx.pdfDoc.context.register(
      passCtx.pdfDoc.context.stream(new TextEncoder().encode("/CIDInit /ProcSet findresource begin")),
    );
    const okCidRef = passCtx.pdfDoc.context.register(
      passCtx.pdfDoc.context.obj({
        Type: PDFName.of("Font"),
        Subtype: PDFName.of("CIDFontType2"),
        BaseFont: PDFName.of("ABCDEF+CustomEmbedded"),
        FontDescriptor: passCtx.pdfDoc.context.register(
          passCtx.pdfDoc.context.obj({
            Type: PDFName.of("FontDescriptor"),
            FontName: PDFName.of("ABCDEF+CustomEmbedded"),
            FontFile2: fontStreamRef,
          }),
        ),
      }),
    );
    const okType0Ref = passCtx.pdfDoc.context.register(
      passCtx.pdfDoc.context.obj({
        Type: PDFName.of("Font"),
        Subtype: PDFName.of("Type0"),
        BaseFont: PDFName.of("ABCDEF+CustomEmbedded"),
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

  it("handles cyclic RoleMap and cyclic /K tree references without stack overflow", async () => {
    const ctx = await createBaseTaggedPdf();
    ctx.structRootDict.set(
      PDFName.of("RoleMap"),
      ctx.pdfDoc.context.obj({
        CustomA: PDFName.of("CustomB"),
        CustomB: PDFName.of("CustomA"),
      }),
    );

    const nodeDict = ctx.pdfDoc.context.obj({
      Type: PDFName.of("StructElem"),
      S: PDFName.of("CustomA"),
      P: ctx.docRef,
      Pg: ctx.page.ref,
    });
    const nodeRef: PDFRef = ctx.pdfDoc.context.register(nodeDict);
    // Self-cycle in /K
    nodeDict.set(PDFName.of("K"), ctx.pdfDoc.context.obj([nodeRef]));
    ctx.docDict.set(PDFName.of("K"), ctx.pdfDoc.context.obj([nodeRef]));

    const report = await auditPdfBytes(await ctx.pdfDoc.save({ useObjectStreams: false }));
    expect(report.tagTree.length).toBeGreaterThan(0);
    for (const issue of report.issues) {
      expect(issue.message).toMatch(MESSAGE_FORMAT);
    }
  });
});
