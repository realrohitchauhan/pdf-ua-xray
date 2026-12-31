import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import {
  PDFBool,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFString,
  StandardFonts,
} from "pdf-lib";
import { describe, expect, it } from "vitest";
import { auditPdfBytes, mergeContrastFindings } from "../../src/core/auditor";
import {
  evaluateWcagContrast,
  hexToRgb,
  sampleMultiPageContrast,
  samplePixelBufferContrast,
} from "../../src/core/contrast";
import { applyQuickFix, buildXmpPacket } from "../../src/core/fixer";
import { formatReportHtml, formatReportJson } from "../../src/core/reports";
import {
  buildBrokenInvoiceSamplePdf,
  buildCompliantSamplePdf,
} from "../../src/core/samples";
import type { AuditReport } from "../../src/core/types";

const MESSAGE_FORMAT = /^\[[A-Z0-9-]+\] — .+\. Expected: .+\. Fix: .+\.$/;

function assertCanonicalMessages(report: AuditReport): void {
  for (const issue of report.issues) {
    expect(issue.message, `Rule ${issue.ruleId} message format`).toMatch(
      MESSAGE_FORMAT,
    );
  }
}

async function createBaseTaggedDoc(opts?: {
  lang?: string | PDFHexString | null;
  title?: string | null;
  displayDocTitle?: boolean | null;
  markInfoMarked?: boolean | null;
  includeStructTreeRoot?: boolean;
  includeXmp?: boolean;
  xmpPart?: string;
  compressXmp?: boolean;
  tabs?: "S" | "R" | null;
  pageCount?: number;
}) {
  const pdfDoc = await PDFDocument.create();
  const pageCount = opts?.pageCount ?? 1;
  const pages = Array.from({ length: pageCount }, () =>
    pdfDoc.addPage([595.28, 841.89]),
  );
  const page = pages[0];

  if (opts?.tabs !== null) {
    for (const p of pages) {
      p.node.set(PDFName.of("Tabs"), PDFName.of(opts?.tabs ?? "S"));
    }
  }

  const title = opts?.title === undefined ? "Q1 Adversarial Fixture" : opts.title;
  if (title) {
    pdfDoc.setTitle(title, {
      showInWindowTitleBar: opts?.displayDocTitle ?? true,
    });
  }

  if (opts?.displayDocTitle !== undefined && opts?.displayDocTitle !== null) {
    pdfDoc.catalog.set(
      PDFName.of("ViewerPreferences"),
      pdfDoc.context.obj({
        DisplayDocTitle: opts.displayDocTitle ? PDFBool.True : PDFBool.False,
      }),
    );
  } else if (opts?.displayDocTitle === null) {
    pdfDoc.catalog.delete(PDFName.of("ViewerPreferences"));
  }

  if (opts?.lang === undefined) {
    pdfDoc.catalog.set(PDFName.of("Lang"), PDFString.of("en-US"));
  } else if (opts.lang instanceof PDFHexString) {
    pdfDoc.catalog.set(PDFName.of("Lang"), opts.lang);
  } else if (opts.lang !== null) {
    pdfDoc.catalog.set(PDFName.of("Lang"), PDFString.of(opts.lang));
  }

  if (opts?.markInfoMarked !== null) {
    pdfDoc.catalog.set(
      PDFName.of("MarkInfo"),
      pdfDoc.context.obj({
        Marked: opts?.markInfoMarked === false ? PDFBool.False : PDFBool.True,
      }),
    );
  }

  if (opts?.includeXmp !== false) {
    const xmp = buildXmpPacket({
      title: title || "XMP Title Only",
      lang: typeof opts?.lang === "string" ? opts.lang : "en-US",
      pdfuaidPart: opts?.xmpPart ?? "1",
    });
    const rawBytes = new TextEncoder().encode(xmp);
    const stream = opts?.compressXmp
      ? pdfDoc.context.stream(new Uint8Array(deflateSync(rawBytes)), {
          Type: "Metadata",
          Subtype: "XML",
          Filter: "FlateDecode",
        })
      : pdfDoc.context.stream(rawBytes, {
          Type: "Metadata",
          Subtype: "XML",
        });
    pdfDoc.catalog.set(PDFName.of("Metadata"), pdfDoc.context.register(stream));
  }

  const structRootDict = pdfDoc.context.obj({
    Type: PDFName.of("StructTreeRoot"),
  });
  const structRootRef = pdfDoc.context.register(structRootDict);
  const docDict = pdfDoc.context.obj({
    Type: PDFName.of("StructElem"),
    S: PDFName.of("Document"),
    P: structRootRef,
    Pg: page.ref,
  });
  const docRef = pdfDoc.context.register(docDict);
  structRootDict.set(PDFName.of("K"), docRef);

  if (opts?.includeStructTreeRoot !== false) {
    pdfDoc.catalog.set(PDFName.of("StructTreeRoot"), structRootRef);
  }

  return { pdfDoc, page, pages, structRootDict, structRootRef, docDict, docRef };
}

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx|js|mjs|css|html)$/.test(entry)) {
      results.push(full);
    }
  }
  return results;
}

describe("Q1 Adversarial PDF Fixture Matrix", () => {
  it("covers PDFUA-TAG-001 partial tagging states", async () => {
    const markedFalse = await createBaseTaggedDoc({ markInfoMarked: false });
    const r1 = await auditPdfBytes(await markedFalse.pdfDoc.save({ useObjectStreams: false }));
    expect(r1.issues.find((i) => i.ruleId === "PDFUA-TAG-001")?.severity).toBe("fail");
    assertCanonicalMessages(r1);

    const noStruct = await createBaseTaggedDoc({ includeStructTreeRoot: false });
    const r2 = await auditPdfBytes(await noStruct.pdfDoc.save({ useObjectStreams: false }));
    expect(r2.issues.find((i) => i.ruleId === "PDFUA-TAG-001")?.severity).toBe("fail");
    assertCanonicalMessages(r2);

    const noMarkInfo = await createBaseTaggedDoc({ markInfoMarked: null });
    const r3 = await auditPdfBytes(await noMarkInfo.pdfDoc.save({ useObjectStreams: false }));
    expect(r3.issues.find((i) => i.ruleId === "PDFUA-TAG-001")?.severity).toBe("fail");
    assertCanonicalMessages(r3);
  });

  it("covers PDFUA-TAG-002 with FlateDecode streams, /Artifact BMC exemptions, and hex-string orphans", async () => {
    const ctx = await createBaseTaggedDoc();
    const font = await ctx.pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontName = ctx.page.node
      .newFontDictionary("F1", font.ref)
      .decodeText()
      .replace(/^\//, "");

    const cleanCompressed = deflateSync(
      new TextEncoder().encode(
        [
          `/H1 <</MCID 0>> BDC`,
          `BT /${fontName} 16 Tf 50 760 Td (Tagged Heading) Tj ET`,
          `EMC`,
          `/Artifact BMC`,
          `BT /${fontName} 8 Tf 50 20 Td (Decorative Page Footer) Tj ET`,
          `EMC`,
        ].join("\n"),
      ),
    );
    ctx.page.node.set(
      PDFName.of("Contents"),
      ctx.pdfDoc.context.register(
        ctx.pdfDoc.context.stream(new Uint8Array(cleanCompressed), {
          Filter: "FlateDecode",
        }),
      ),
    );
    const h1Ref = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.obj({
        Type: PDFName.of("StructElem"),
        S: PDFName.of("H1"),
        P: ctx.docRef,
        Pg: ctx.page.ref,
        K: PDFNumber.of(0),
      }),
    );
    ctx.docDict.set(PDFName.of("K"), ctx.pdfDoc.context.obj([h1Ref]));

    const cleanReport = await auditPdfBytes(await ctx.pdfDoc.save({ useObjectStreams: false }));
    expect(cleanReport.issues.find((i) => i.ruleId === "PDFUA-TAG-002")?.severity).toBe("pass");
    assertCanonicalMessages(cleanReport);

    // Hex-string orphan outside BDC/EMC inside compressed stream -> fail
    const orphanCompressed = deflateSync(
      new TextEncoder().encode(
        [
          `/H1 <</MCID 0>> BDC`,
          `BT /${fontName} 16 Tf 50 760 Td (Tagged Heading) Tj ET`,
          `EMC`,
          `BT /${fontName} 10 Tf 50 680 Td <4F727068616E> Tj ET`,
        ].join("\n"),
      ),
    );
    ctx.page.node.set(
      PDFName.of("Contents"),
      ctx.pdfDoc.context.register(
        ctx.pdfDoc.context.stream(new Uint8Array(orphanCompressed), {
          Filter: "FlateDecode",
        }),
      ),
    );
    const orphanReport = await auditPdfBytes(await ctx.pdfDoc.save({ useObjectStreams: false }));
    expect(orphanReport.issues.find((i) => i.ruleId === "PDFUA-TAG-002")?.severity).toBe("fail");
    assertCanonicalMessages(orphanReport);
  });

  it("covers PDFUA-LANG-001 and PDFUA-LANG-002 edge cases including PDFHexString /Lang", async () => {
    const badBcp = await createBaseTaggedDoc({ lang: "english_us" });
    const rWarn = await auditPdfBytes(await badBcp.pdfDoc.save({ useObjectStreams: false }));
    expect(rWarn.issues.find((i) => i.ruleId === "PDFUA-LANG-001")?.severity).toBe("warn");

    const wsLang = await createBaseTaggedDoc({ lang: "   " });
    const rWs = await auditPdfBytes(await wsLang.pdfDoc.save({ useObjectStreams: false }));
    expect(rWs.issues.find((i) => i.ruleId === "PDFUA-LANG-001")?.severity).toBe("fail");

    // PDFHexString encoded "de-DE"
    const hexLang = await createBaseTaggedDoc({
      lang: PDFHexString.fromText("de-DE"),
      includeXmp: false,
    });
    const hexBytes = await hexLang.pdfDoc.save({ useObjectStreams: false });
    const rHex = await auditPdfBytes(hexBytes);
    expect(rHex.metadata.lang).toBe("de-DE");
    expect(rHex.issues.find((i) => i.ruleId === "PDFUA-LANG-001")?.severity).toBe("pass");

    // Quick-Fix preserves PDFHexString /Lang when setting XMP without overriding lang
    const patched = await applyQuickFix(hexBytes, { setPdfuaidPart1: true });
    const rPatched = await auditPdfBytes(patched);
    expect(rPatched.metadata.lang).toBe("de-DE");
    expect(rPatched.metadata.pdfuaidPart).toBe("1");

    // Empty /Lang on <Span> fails PDFUA-LANG-002, invalid /Lang on /Artifact is ignored
    const overrideCtx = await createBaseTaggedDoc();
    const badSpanRef = overrideCtx.pdfDoc.context.register(
      overrideCtx.pdfDoc.context.obj({
        Type: PDFName.of("StructElem"),
        S: PDFName.of("Span"),
        P: overrideCtx.docRef,
        Pg: overrideCtx.page.ref,
        Lang: PDFString.of("   "),
      }),
    );
    const artSpanRef = overrideCtx.pdfDoc.context.register(
      overrideCtx.pdfDoc.context.obj({
        Type: PDFName.of("StructElem"),
        S: PDFName.of("Artifact"),
        P: overrideCtx.docRef,
        Pg: overrideCtx.page.ref,
        Lang: PDFString.of("not_valid"),
      }),
    );
    overrideCtx.docDict.set(
      PDFName.of("K"),
      overrideCtx.pdfDoc.context.obj([badSpanRef, artSpanRef]),
    );
    const rOverride = await auditPdfBytes(await overrideCtx.pdfDoc.save({ useObjectStreams: false }));
    const lang2Issues = rOverride.issues.filter((i) => i.ruleId === "PDFUA-LANG-002");
    expect(lang2Issues).toHaveLength(1);
    expect(lang2Issues[0].severity).toBe("fail");
  });

  it("covers PDFUA-TITLE-001 and PDFUA-XMP-001 (XMP-only escaped title, FlateDecode XMP, part=2)", async () => {
    // XMP-only dc:title with XML entities + DisplayDocTitle: true passes PDFUA-TITLE-001
    const xmpTitleCtx = await createBaseTaggedDoc({
      title: null,
      displayDocTitle: true,
      includeXmp: false,
    });
    const xmp = buildXmpPacket({
      title: 'EU Brief & "Annex <1>"',
      lang: "en-US",
      pdfuaidPart: "1",
    });
    xmpTitleCtx.pdfDoc.catalog.set(
      PDFName.of("Metadata"),
      xmpTitleCtx.pdfDoc.context.register(
        xmpTitleCtx.pdfDoc.context.stream(new TextEncoder().encode(xmp), {
          Type: "Metadata",
          Subtype: "XML",
        }),
      ),
    );
    const rXmpTitle = await auditPdfBytes(await xmpTitleCtx.pdfDoc.save({ useObjectStreams: false }));
    expect(rXmpTitle.metadata.title).toBe('EU Brief & "Annex <1>"');
    expect(rXmpTitle.issues.find((i) => i.ruleId === "PDFUA-TITLE-001")?.severity).toBe("pass");

    // FlateDecode compressed XMP with pdfuaid:part=1 passes
    const compCtx = await createBaseTaggedDoc({ compressXmp: true, xmpPart: "1" });
    const rComp = await auditPdfBytes(await compCtx.pdfDoc.save({ useObjectStreams: false }));
    expect(rComp.metadata.pdfuaidPart).toBe("1");
    expect(rComp.issues.find((i) => i.ruleId === "PDFUA-XMP-001")?.severity).toBe("pass");

    // pdfuaid:part=2 fails v1 PDF/UA-1 rule
    const part2Ctx = await createBaseTaggedDoc({ xmpPart: "2" });
    const rPart2 = await auditPdfBytes(await part2Ctx.pdfDoc.save({ useObjectStreams: false }));
    expect(rPart2.issues.find((i) => i.ruleId === "PDFUA-XMP-001")?.severity).toBe("fail");

    // Title present + DisplayDocTitle missing fails
    const noDisplayCtx = await createBaseTaggedDoc({ displayDocTitle: null });
    const rNoDisplay = await auditPdfBytes(await noDisplayCtx.pdfDoc.save({ useObjectStreams: false }));
    expect(rNoDisplay.issues.find((i) => i.ruleId === "PDFUA-TITLE-001")?.severity).toBe("fail");
  });

  it("covers PDFUA-HEAD-001 edge cases (none, start H2, deep skip, valid return, artifact heading)", async () => {
    const noHead = await createBaseTaggedDoc();
    const rNone = await auditPdfBytes(await noHead.pdfDoc.save({ useObjectStreams: false }));
    expect(rNone.issues.find((i) => i.ruleId === "PDFUA-HEAD-001")?.severity).toBe("warn");

    const seqCtx = await createBaseTaggedDoc();
    const mkH = (s: string) =>
      seqCtx.pdfDoc.context.register(
        seqCtx.pdfDoc.context.obj({
          Type: PDFName.of("StructElem"),
          S: PDFName.of(s),
          P: seqCtx.docRef,
          Pg: seqCtx.page.ref,
          ActualText: PDFString.of(s),
        }),
      );
    // H1 -> H2 -> H3 -> H2 is valid; /Artifact H5 must be ignored
    const artH5 = seqCtx.pdfDoc.context.register(
      seqCtx.pdfDoc.context.obj({
        Type: PDFName.of("StructElem"),
        S: PDFName.of("Artifact"),
        P: seqCtx.docRef,
        Pg: seqCtx.page.ref,
        K: mkH("H5"),
      }),
    );
    seqCtx.docDict.set(
      PDFName.of("K"),
      seqCtx.pdfDoc.context.obj([mkH("H1"), mkH("H2"), mkH("H3"), mkH("H2"), artH5]),
    );
    const rValid = await auditPdfBytes(await seqCtx.pdfDoc.save({ useObjectStreams: false }));
    expect(rValid.issues.find((i) => i.ruleId === "PDFUA-HEAD-001")?.severity).toBe("pass");

    // Start H2 -> H4 produces two fail issues
    seqCtx.docDict.set(
      PDFName.of("K"),
      seqCtx.pdfDoc.context.obj([mkH("H2"), mkH("H4")]),
    );
    const rBad = await auditPdfBytes(await seqCtx.pdfDoc.save({ useObjectStreams: false }));
    const headFails = rBad.issues.filter(
      (i) => i.ruleId === "PDFUA-HEAD-001" && i.severity === "fail",
    );
    expect(headFails).toHaveLength(2);
    assertCanonicalMessages(rBad);
  });

  it("covers PDFUA-ALT-001 whitespace /Alt, PDFHexString /Alt, nested /Artifact /Figure, and multi-figure Quick-Fix", async () => {
    const ctx = await createBaseTaggedDoc();
    const figWsRef = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.obj({
        Type: PDFName.of("StructElem"),
        S: PDFName.of("Figure"),
        P: ctx.docRef,
        Pg: ctx.page.ref,
        Alt: PDFString.of("   "),
      }),
    );
    const figHexRef = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.obj({
        Type: PDFName.of("StructElem"),
        S: PDFName.of("Figure"),
        P: ctx.docRef,
        Pg: ctx.page.ref,
        Alt: PDFHexString.fromText("Quarterly revenue bar chart"),
      }),
    );
    const figArtChildRef = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.obj({
        Type: PDFName.of("StructElem"),
        S: PDFName.of("Figure"),
        P: ctx.docRef,
        Pg: ctx.page.ref,
      }),
    );
    const artWrapperRef = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.obj({
        Type: PDFName.of("StructElem"),
        S: PDFName.of("Artifact"),
        P: ctx.docRef,
        Pg: ctx.page.ref,
        K: figArtChildRef,
      }),
    );
    ctx.docDict.set(
      PDFName.of("K"),
      ctx.pdfDoc.context.obj([figWsRef, figHexRef, artWrapperRef]),
    );

    const bytes = await ctx.pdfDoc.save({ useObjectStreams: false });
    const before = await auditPdfBytes(bytes);
    expect(before.summary.figuresTotal).toBe(2);
    expect(before.summary.figuresMissingAlt).toBe(1);
    expect(before.missingAltFigures).toHaveLength(1);

    const target = before.missingAltFigures[0];
    const patched = await applyQuickFix(bytes, {
      altTexts: { [target.tagNodeId]: "Accessibility compliance seal" },
    });
    const after = await auditPdfBytes(patched);
    expect(after.summary.figuresMissingAlt).toBe(0);
    expect(
      after.issues.some((i) => i.ruleId === "PDFUA-ALT-001" && i.severity === "fail"),
    ).toBe(false);
  });

  it("covers PDFUA-TBL-001/002/003 and PDFUA-LIST-001 matrix", async () => {
    const ctx = await createBaseTaggedDoc();
    const emptyTbl = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.obj({
        Type: PDFName.of("StructElem"),
        S: PDFName.of("Table"),
        P: ctx.docRef,
        Pg: ctx.page.ref,
      }),
    );
    const validTbl = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.obj({
        Type: PDFName.of("StructElem"),
        S: PDFName.of("Table"),
        P: ctx.docRef,
        Pg: ctx.page.ref,
      }),
    );
    const tr = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.obj({
        Type: PDFName.of("StructElem"),
        S: PDFName.of("TR"),
        P: validTbl,
        Pg: ctx.page.ref,
      }),
    );
    const thBadScope = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.obj({
        Type: PDFName.of("StructElem"),
        S: PDFName.of("TH"),
        P: tr,
        Pg: ctx.page.ref,
        A: ctx.pdfDoc.context.obj({ O: PDFName.of("Table"), Scope: PDFName.of("Invalid") }),
      }),
    );
    const thArrayScope = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.obj({
        Type: PDFName.of("StructElem"),
        S: PDFName.of("TH"),
        P: tr,
        Pg: ctx.page.ref,
        A: ctx.pdfDoc.context.obj([
          ctx.pdfDoc.context.obj({ O: PDFName.of("Layout"), BBox: ctx.pdfDoc.context.obj([50, 500, 150, 520]) }),
          ctx.pdfDoc.context.obj({ O: PDFName.of("Table"), Scope: PDFName.of("Both") }),
        ]),
      }),
    );
    (ctx.pdfDoc.context.lookup(tr) as typeof ctx.docDict).set(
      PDFName.of("K"),
      ctx.pdfDoc.context.obj([thBadScope, thArrayScope]),
    );
    (ctx.pdfDoc.context.lookup(validTbl) as typeof ctx.docDict).set(
      PDFName.of("K"),
      ctx.pdfDoc.context.obj([tr]),
    );

    const emptyList = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.obj({
        Type: PDFName.of("StructElem"),
        S: PDFName.of("L"),
        P: ctx.docRef,
        Pg: ctx.page.ref,
      }),
    );
    const badLi = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.obj({
        Type: PDFName.of("StructElem"),
        S: PDFName.of("LI"),
        P: emptyList,
        Pg: ctx.page.ref,
      }),
    );
    const listMissingBody = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.obj({
        Type: PDFName.of("StructElem"),
        S: PDFName.of("L"),
        P: ctx.docRef,
        Pg: ctx.page.ref,
        K: ctx.pdfDoc.context.obj([badLi]),
      }),
    );

    ctx.docDict.set(
      PDFName.of("K"),
      ctx.pdfDoc.context.obj([emptyTbl, validTbl, emptyList, listMissingBody]),
    );

    const report = await auditPdfBytes(await ctx.pdfDoc.save({ useObjectStreams: false }));
    expect(report.issues.some((i) => i.ruleId === "PDFUA-TBL-001" && i.severity === "fail")).toBe(true);
    const scopeFails = report.issues.filter((i) => i.ruleId === "PDFUA-TBL-003" && i.severity === "fail");
    expect(scopeFails).toHaveLength(1);
    const listFails = report.issues.filter((i) => i.ruleId === "PDFUA-LIST-001" && i.severity === "fail");
    expect(listFails).toHaveLength(2);
    assertCanonicalMessages(report);
  });

  it("covers multi-page PDFUA-TABS-001, multi-column PDFUA-ORDER-001, and zero-size MediaBox bbox guard", async () => {
    const ctx = await createBaseTaggedDoc({ pageCount: 2, tabs: null });
    ctx.pages[0].node.set(PDFName.of("Tabs"), PDFName.of("S"));
    ctx.pages[1].node.set(PDFName.of("Tabs"), PDFName.of("R"));

    // Two-column layout: column 1 bottom -> column 2 top must NOT trigger ORDER warning
    const col1 = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.obj({
        Type: PDFName.of("StructElem"),
        S: PDFName.of("P"),
        P: ctx.docRef,
        Pg: ctx.pages[0].ref,
        ActualText: PDFString.of("Col 1 bottom"),
        A: ctx.pdfDoc.context.obj({ O: PDFName.of("Layout"), BBox: ctx.pdfDoc.context.obj([40, 100, 240, 120]) }),
      }),
    );
    const col2 = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.obj({
        Type: PDFName.of("StructElem"),
        S: PDFName.of("P"),
        P: ctx.docRef,
        Pg: ctx.pages[0].ref,
        ActualText: PDFString.of("Col 2 top"),
        A: ctx.pdfDoc.context.obj({ O: PDFName.of("Layout"), BBox: ctx.pdfDoc.context.obj([320, 720, 540, 740]) }),
      }),
    );
    ctx.docDict.set(PDFName.of("K"), ctx.pdfDoc.context.obj([col1, col2]));

    const report = await auditPdfBytes(await ctx.pdfDoc.save({ useObjectStreams: false }));
    const tabsFail = report.issues.find((i) => i.ruleId === "PDFUA-TABS-001");
    expect(tabsFail?.severity).toBe("fail");
    expect(tabsFail?.page).toBe(2);
    expect(report.issues.find((i) => i.ruleId === "PDFUA-ORDER-001")?.severity).toBe("pass");

    // Zero-size MediaBox must never produce NaN or Infinity bbox coordinates
    const zeroCtx = await createBaseTaggedDoc();
    zeroCtx.page.node.set(PDFName.of("MediaBox"), zeroCtx.pdfDoc.context.obj([0, 0, 0, 0]));
    const pRef = zeroCtx.pdfDoc.context.register(
      zeroCtx.pdfDoc.context.obj({
        Type: PDFName.of("StructElem"),
        S: PDFName.of("P"),
        P: zeroCtx.docRef,
        Pg: zeroCtx.page.ref,
        A: zeroCtx.pdfDoc.context.obj({ O: PDFName.of("Layout"), BBox: zeroCtx.pdfDoc.context.obj([10, 10, 100, 30]) }),
      }),
    );
    zeroCtx.docDict.set(PDFName.of("K"), pRef);
    const zeroReport = await auditPdfBytes(await zeroCtx.pdfDoc.save({ useObjectStreams: false }));
    const bbox = zeroReport.flatReadingOrder[0]?.bbox;
    expect(bbox).toBeDefined();
    expect(Number.isFinite(bbox?.x)).toBe(true);
    expect(Number.isFinite(bbox?.y)).toBe(true);
    expect(Number.isFinite(bbox?.w)).toBe(true);
    expect(Number.isFinite(bbox?.h)).toBe(true);
  });

  it("covers PDFUA-FONT-001/002 Type3, FontFile3, and empty /ToUnicode stream", async () => {
    const ctx = await createBaseTaggedDoc();
    const type3Ref = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.obj({
        Type: PDFName.of("Font"),
        Subtype: PDFName.of("Type3"),
        BaseFont: PDFName.of("InlineIcons"),
        CharProcs: ctx.pdfDoc.context.obj({}),
        ToUnicode: ctx.pdfDoc.context.register(ctx.pdfDoc.context.stream(new Uint8Array(0))),
      }),
    );
    const fontFile3Ref = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.stream(new Uint8Array([1, 2, 3])),
    );
    const type1Ref = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.obj({
        Type: PDFName.of("Font"),
        Subtype: PDFName.of("Type1"),
        BaseFont: PDFName.of("CustomCFF"),
        Encoding: PDFName.of("WinAnsiEncoding"),
        FontDescriptor: ctx.pdfDoc.context.register(
          ctx.pdfDoc.context.obj({
            Type: PDFName.of("FontDescriptor"),
            FontName: PDFName.of("CustomCFF"),
            FontFile3: fontFile3Ref,
          }),
        ),
      }),
    );
    ctx.page.node.set(
      PDFName.of("Resources"),
      ctx.pdfDoc.context.obj({
        Font: ctx.pdfDoc.context.obj({ F1: type3Ref, F2: type1Ref }),
      }),
    );
    const report = await auditPdfBytes(await ctx.pdfDoc.save({ useObjectStreams: false }));
    expect(report.issues.find((i) => i.ruleId === "PDFUA-FONT-001")?.severity).toBe("pass");
    const unicodeFails = report.issues.filter((i) => i.ruleId === "PDFUA-FONT-002" && i.severity === "fail");
    expect(unicodeFails).toHaveLength(1);
    expect(unicodeFails[0].whatFailed).toContain("InlineIcons");
  });

  it("covers WCAG-CONT-001 boundaries, zero-sized buffers, null pages, and mergeContrastFindings", async () => {
    const white = hexToRgb("#FFFFFF");
    const grayForLarge = hexToRgb("#8A8A8A"); // ~3.48:1 on white (passes large 3.0, fails normal 4.5)
    expect(evaluateWcagContrast(grayForLarge, white, 14, false).passes).toBe(false);
    expect(evaluateWcagContrast(grayForLarge, white, 14, true).passes).toBe(true);
    expect(evaluateWcagContrast(grayForLarge, white, 18, false).passes).toBe(true);

    expect(
      samplePixelBufferContrast(new Uint8ClampedArray(0), 0, 0, [], 200, 100, 1),
    ).toEqual([]);

    const mp = await sampleMultiPageContrast([
      {
        pageNumber: 1,
        pageWidthPt: 200,
        pageHeightPt: 100,
        textItems: [],
        getPixelBuffer: async () => null,
      },
    ]);
    expect(mp.pagesChecked).toBe(0);
    expect(mp.issues).toEqual([]);

    const base = await auditPdfBytes(await buildCompliantSamplePdf());
    const mergedPass = mergeContrastFindings(base, 1, []);
    expect(mergedPass.summary.contrastChecked).toBe(true);
    expect(
      mergedPass.issues.some((i) => i.ruleId === "WCAG-CONT-001" && i.severity === "pass" && i.page === 1),
    ).toBe(true);
  });

  it("covers PDFUA-SEC-001 (P bit 10 set still blocked), PDFUA-SCAN-001 (whitespace-only Tj), and PDFUA-PARSE-001", async () => {
    // Encrypted with P bit 10 SET (512)
    const encDoc = await PDFDocument.create();
    encDoc.addPage([400, 300]);
    const encRef = encDoc.context.register(
      encDoc.context.obj({
        Filter: PDFName.of("Standard"),
        V: PDFNumber.of(2),
        R: PDFNumber.of(3),
        Length: PDFNumber.of(128),
        P: PDFNumber.of(-3904 | (1 << 9)),
        O: PDFString.of("0123456789abcdef0123456789abcdef"),
        U: PDFString.of("fedcba9876543210fedcba9876543210"),
      }),
    );
    encDoc.context.trailerInfo.Encrypt = encRef;
    const encBytes = await encDoc.save({ useObjectStreams: false });
    const encReport = await auditPdfBytes(encBytes, "enc-allowed.pdf");
    expect(encReport.classification?.kind).toBe("encrypted");
    expect(encReport.classification?.accessibilityExtractionAllowed).toBe(true);
    expect(encReport.metadata.quickFixSupported).toBe(false);
    await expect(applyQuickFix(encBytes, { title: "Blocked" })).rejects.toThrow(/encrypted/i);

    // Scanned PDF with whitespace-only (   ) Tj and <2020> Tj must still classify as scanned
    const scanDoc = await PDFDocument.create();
    const sPage = scanDoc.addPage([400, 300]);
    const imgRef = scanDoc.context.register(
      scanDoc.context.stream(new Uint8Array([255, 255, 255]), {
        Type: "XObject",
        Subtype: "Image",
        Width: 1,
        Height: 1,
        ColorSpace: "DeviceRGB",
        BitsPerComponent: 8,
      }),
    );
    sPage.node.setXObject(PDFName.of("Im1"), imgRef);
    sPage.node.set(
      PDFName.of("Contents"),
      scanDoc.context.register(
        scanDoc.context.stream("q 400 0 0 300 0 0 cm /Im1 Do Q BT (   ) Tj <2020> Tj ET"),
      ),
    );
    const scanReport = await auditPdfBytes(await scanDoc.save({ useObjectStreams: false }));
    expect(scanReport.classification?.kind).toBe("scanned");
    expect(scanReport.issues.some((i) => i.ruleId === "PDFUA-SCAN-001")).toBe(true);

    // Malformed PDF with %PDF- beyond byte 1024 fails PDFUA-PARSE-001
    const lateHeader = new Uint8Array(1100);
    lateHeader.fill(0x20);
    lateHeader.set(new TextEncoder().encode("%PDF-1.7\n"), 1030);
    const parseReport = await auditPdfBytes(lateHeader, "late-header.pdf");
    expect(parseReport.classification?.kind).toBe("malformed");
    expect(parseReport.issues[0]?.ruleId).toBe("PDFUA-PARSE-001");
  });

  it("handles cyclic /K structure trees safely in applyQuickFix", async () => {
    const ctx = await createBaseTaggedDoc();
    const cyclicDict = ctx.pdfDoc.context.obj({
      Type: PDFName.of("StructElem"),
      S: PDFName.of("Figure"),
      P: ctx.docRef,
      Pg: ctx.page.ref,
    });
    const cyclicRef: PDFRef = ctx.pdfDoc.context.register(cyclicDict);
    cyclicDict.set(PDFName.of("K"), ctx.pdfDoc.context.obj([cyclicRef]));
    ctx.docDict.set(PDFName.of("K"), ctx.pdfDoc.context.obj([cyclicRef]));

    const bytes = await ctx.pdfDoc.save({ useObjectStreams: false });
    const patched = await applyQuickFix(bytes, {
      altTexts: { "tag-1": "Safe cyclic figure alt" },
    });
    const report = await auditPdfBytes(patched);
    expect(report.summary.figuresTotal).toBe(1);
    expect(report.summary.figuresMissingAlt).toBe(0);
  });

  it("escapes adversarial XSS payloads in HTML report exports and keeps zero external resources", async () => {
    const xssTitle = '<script>alert("xss")</script>';
    const xssAlt = '"><img src=x onerror=alert(1)>';
    const ctx = await createBaseTaggedDoc({ title: xssTitle, lang: "en-US" });
    const figRef = ctx.pdfDoc.context.register(
      ctx.pdfDoc.context.obj({
        Type: PDFName.of("StructElem"),
        S: PDFName.of("Figure"),
        P: ctx.docRef,
        Pg: ctx.page.ref,
        Alt: PDFString.of(xssAlt),
      }),
    );
    ctx.docDict.set(PDFName.of("K"), figRef);

    const report = await auditPdfBytes(
      await ctx.pdfDoc.save({ useObjectStreams: false }),
      "<img onerror=alert(2)>.pdf",
    );
    const html = formatReportHtml(report);
    expect(html).not.toContain("<script>alert");
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("<img onerror=");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&lt;img");
    expect(html).not.toMatch(/src\s*=\s*["']https?:\/\//i);
    expect(html).not.toMatch(/href\s*=\s*["']https?:\/\//i);

    const jsonParsed = JSON.parse(formatReportJson(report)) as AuditReport;
    expect(jsonParsed.metadata.title).toBe(xssTitle);
  });

  it("enforces the zero-backend invariant across src/ and keeps full Quick-Fix roundtrip green", async () => {
    const srcFiles = collectSourceFiles(join(process.cwd(), "src"));
    expect(srcFiles.length).toBeGreaterThan(10);

    const forbiddenApi = /\b(fetch|XMLHttpRequest|WebSocket|sendBeacon)\s*\(/;
    for (const file of srcFiles) {
      const content = readFileSync(file, "utf8");
      expect(forbiddenApi.test(content), `Forbidden network API in ${file}`).toBe(false);
    }

    const broken = await buildBrokenInvoiceSamplePdf();
    const before = await auditPdfBytes(broken);
    const patched = await applyQuickFix(broken, {
      title: "Remediated Invoice & Summary",
      displayDocTitle: true,
      lang: "en-US",
      setPdfuaidPart1: true,
      altTexts: { [before.missingAltFigures[0].tagNodeId]: "Company logo" },
    });
    const after = await auditPdfBytes(patched);
    expect(after.metadata.title).toBe("Remediated Invoice & Summary");
    expect(after.metadata.displayDocTitle).toBe(true);
    expect(after.metadata.lang).toBe("en-US");
    // Sample still has other failures, so no PDF/UA claim is written.
    expect(after.metadata.pdfuaidPart).toBeNull();
    expect(after.summary.figuresMissingAlt).toBe(0);
  });
});
