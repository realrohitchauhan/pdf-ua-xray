import {
  PDFBool,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFString,
  StandardFonts,
} from "pdf-lib";
import { describe, expect, it } from "vitest";
import { auditPdfBytes } from "../../src/core/auditor";
import {
  HIGH_MEMORY_GUARD_BYTES,
  getEdgeCaseDiagnostic,
  isQuickFixSupported,
  requiresHighMemoryGuard,
  summarizeFontStatus,
} from "../../src/core/diagnostics";
import { buildXmpPacket } from "../../src/core/fixer";
import { LOCALES, UI_STRINGS } from "../../src/core/i18n";
import {
  buildBrokenInvoiceSamplePdf,
  buildCompliantSamplePdf,
} from "../../src/core/samples";
import type { AuditReport } from "../../src/core/types";

async function buildScannedPdf(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([400, 300]);
  const imgRef = pdfDoc.context.register(
    pdfDoc.context.stream(new Uint8Array([255, 255, 255]), {
      Type: "XObject",
      Subtype: "Image",
      Width: 1,
      Height: 1,
      ColorSpace: "DeviceRGB",
      BitsPerComponent: 8,
    }),
  );
  page.node.setXObject(PDFName.of("Im1"), imgRef);
  page.node.set(
    PDFName.of("Contents"),
    pdfDoc.context.register(
      pdfDoc.context.stream("q 400 0 0 300 0 0 cm /Im1 Do Q"),
    ),
  );
  return pdfDoc.save({ useObjectStreams: false });
}

async function buildEncryptedPdf(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.addPage([400, 300]);
  const encryptRef = pdfDoc.context.register(
    pdfDoc.context.obj({
      Filter: PDFName.of("Standard"),
      V: PDFNumber.of(2),
      R: PDFNumber.of(3),
      Length: PDFNumber.of(128),
      P: PDFNumber.of(-3904),
      O: PDFString.of("0123456789abcdef0123456789abcdef"),
      U: PDFString.of("fedcba9876543210fedcba9876543210"),
    }),
  );
  pdfDoc.context.trailerInfo.Encrypt = encryptRef;
  return pdfDoc.save({ useObjectStreams: false });
}

async function createTaggedBaseDoc() {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([200, 100]);
  pdfDoc.setTitle("U3 Diagnostics Test", { showInWindowTitleBar: true });
  pdfDoc.catalog.set(PDFName.of("Lang"), PDFString.of("en-US"));
  pdfDoc.catalog.set(
    PDFName.of("MarkInfo"),
    pdfDoc.context.obj({ Marked: PDFBool.True }),
  );
  const xmp = buildXmpPacket({
    title: "U3 Diagnostics Test",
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
  pdfDoc.catalog.set(
    PDFName.of("StructTreeRoot"),
    pdfDoc.context.register(
      pdfDoc.context.obj({ Type: PDFName.of("StructTreeRoot") }),
    ),
  );
  return { pdfDoc, page };
}

describe("U3 Edge-Case Diagnostics & Font/Unicode Inspector Helpers", () => {
  it("enforces the >150 MB RAM guard boundary accurately", () => {
    expect(HIGH_MEMORY_GUARD_BYTES).toBe(150 * 1024 * 1024);
    expect(requiresHighMemoryGuard(0)).toBe(false);
    expect(requiresHighMemoryGuard(HIGH_MEMORY_GUARD_BYTES)).toBe(false);
    expect(requiresHighMemoryGuard(HIGH_MEMORY_GUARD_BYTES + 1)).toBe(true);
  });

  it("returns structured diagnostics and disables Quick-Fix for malformed, encrypted, and scanned PDFs", async () => {
    expect(getEdgeCaseDiagnostic(null)).toBeNull();
    expect(isQuickFixSupported(null)).toBe(false);

    // Malformed
    const malformedReport = await auditPdfBytes(
      new TextEncoder().encode("not a pdf"),
      "broken.pdf",
    );
    const malformedDiag = getEdgeCaseDiagnostic(malformedReport);
    expect(malformedDiag?.kind).toBe("malformed");
    expect(malformedDiag?.ruleId).toBe("PDFUA-PARSE-001");
    expect(malformedDiag?.severity).toBe("fail");
    expect(malformedDiag?.quickFixDisabled).toBe(true);
    expect(isQuickFixSupported(malformedReport)).toBe(false);

    // Encrypted
    const encryptedReport = await auditPdfBytes(
      await buildEncryptedPdf(),
      "encrypted.pdf",
    );
    const encryptedDiag = getEdgeCaseDiagnostic(encryptedReport);
    expect(encryptedDiag?.kind).toBe("encrypted");
    expect(encryptedDiag?.ruleId).toBe("PDFUA-SEC-001");
    expect(encryptedDiag?.severity).toBe("fail");
    expect(encryptedDiag?.quickFixDisabled).toBe(true);
    expect(isQuickFixSupported(encryptedReport)).toBe(false);

    // Scanned image-only
    const scannedReport = await auditPdfBytes(
      await buildScannedPdf(),
      "scanned.pdf",
    );
    const scannedDiag = getEdgeCaseDiagnostic(scannedReport);
    expect(scannedDiag?.kind).toBe("scanned");
    expect(scannedDiag?.ruleId).toBe("PDFUA-SCAN-001");
    expect(scannedDiag?.severity).toBe("warn");
    expect(scannedDiag?.quickFixDisabled).toBe(true);
    expect(isQuickFixSupported(scannedReport)).toBe(false);

    // Valid compliant sample
    const compliantReport = await auditPdfBytes(
      await buildCompliantSamplePdf(),
      "compliant.pdf",
    );
    expect(getEdgeCaseDiagnostic(compliantReport)).toBeNull();
    expect(isQuickFixSupported(compliantReport)).toBe(true);
  });

  it("falls back to issue rule IDs when imported JSON reports omit classification", () => {
    const legacyReport: AuditReport = {
      generatedAt: "2026-12-28T00:00:00.000Z",
      engineVersion: "0.1.0",
      metadata: {
        fileName: "legacy-encrypted.pdf",
        fileSizeBytes: 1200,
        pageCount: 1,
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
      },
      summary: {
        totalChecks: 1,
        fail: 1,
        warn: 0,
        pass: 0,
        score: 0,
        isCompliant: false,
        figuresTotal: 0,
        figuresMissingAlt: 0,
        tablesTotal: 0,
        headingsCount: 0,
        artifactsCount: 0,
        contrastChecked: false,
      },
      tagTree: [],
      flatReadingOrder: [],
      issues: [
        {
          id: "rule-sec",
          ruleId: "PDFUA-SEC-001",
          standard: "PDF/UA-1",
          clause: "ISO 14289-1 §7.16",
          severity: "fail",
          category: "security",
          whatFailed: "Document is encrypted",
          expected: "Unencrypted PDF",
          fix: "Remove encryption",
          message:
            "[PDFUA-SEC-001] — Document is encrypted. Expected: Unencrypted PDF. Fix: Remove encryption.",
        },
      ],
      screenReaderFlow: [],
      missingAltFigures: [],
      pageSizes: [],
    };

    const diag = getEdgeCaseDiagnostic(legacyReport);
    expect(diag?.kind).toBe("encrypted");
    expect(diag?.ruleId).toBe("PDFUA-SEC-001");
    expect(isQuickFixSupported(legacyReport)).toBe(false);
  });

  it("summarizes font embedding and /ToUnicode status rows accurately across font states", async () => {
    expect(summarizeFontStatus(null).embeddingStatus).toBe("none");
    expect(summarizeFontStatus(null).toUnicodeStatus).toBe("none");

    // 1. Embedded custom Type0 font with /ToUnicode -> both pass
    const okCtx = await createTaggedBaseDoc();
    const fontStreamRef = okCtx.pdfDoc.context.register(
      okCtx.pdfDoc.context.stream(new Uint8Array([1, 2, 3])),
    );
    const toUnicodeRef = okCtx.pdfDoc.context.register(
      okCtx.pdfDoc.context.stream(new TextEncoder().encode("/CIDInit begin")),
    );
    const okCidRef = okCtx.pdfDoc.context.register(
      okCtx.pdfDoc.context.obj({
        Type: PDFName.of("Font"),
        Subtype: PDFName.of("CIDFontType2"),
        BaseFont: PDFName.of("ABCDEF+Sans"),
        FontDescriptor: okCtx.pdfDoc.context.register(
          okCtx.pdfDoc.context.obj({
            Type: PDFName.of("FontDescriptor"),
            FontName: PDFName.of("ABCDEF+Sans"),
            FontFile2: fontStreamRef,
          }),
        ),
      }),
    );
    const okType0Ref = okCtx.pdfDoc.context.register(
      okCtx.pdfDoc.context.obj({
        Type: PDFName.of("Font"),
        Subtype: PDFName.of("Type0"),
        BaseFont: PDFName.of("ABCDEF+Sans"),
        Encoding: PDFName.of("Identity-H"),
        DescendantFonts: okCtx.pdfDoc.context.obj([okCidRef]),
        ToUnicode: toUnicodeRef,
      }),
    );
    okCtx.page.node.set(
      PDFName.of("Resources"),
      okCtx.pdfDoc.context.obj({ Font: okCtx.pdfDoc.context.obj({ F1: okType0Ref }) }),
    );
    const okReport = await auditPdfBytes(
      await okCtx.pdfDoc.save({ useObjectStreams: false }),
    );
    const okSummary = summarizeFontStatus(okReport);
    expect(okSummary.total).toBe(1);
    expect(okSummary.embeddedCount).toBe(1);
    expect(okSummary.toUnicodeCount).toBe(1);
    expect(okSummary.embeddingStatus).toBe("pass");
    expect(okSummary.toUnicodeStatus).toBe("pass");

    // 2. Unembedded custom font + missing /ToUnicode -> both fail
    const failCtx = await createTaggedBaseDoc();
    const failCidRef = failCtx.pdfDoc.context.register(
      failCtx.pdfDoc.context.obj({
        Type: PDFName.of("Font"),
        Subtype: PDFName.of("CIDFontType2"),
        BaseFont: PDFName.of("CustomMissing"),
        FontDescriptor: failCtx.pdfDoc.context.register(
          failCtx.pdfDoc.context.obj({
            Type: PDFName.of("FontDescriptor"),
            FontName: PDFName.of("CustomMissing"),
          }),
        ),
      }),
    );
    const failType0Ref = failCtx.pdfDoc.context.register(
      failCtx.pdfDoc.context.obj({
        Type: PDFName.of("Font"),
        Subtype: PDFName.of("Type0"),
        BaseFont: PDFName.of("CustomMissing"),
        Encoding: PDFName.of("Identity-H"),
        DescendantFonts: failCtx.pdfDoc.context.obj([failCidRef]),
      }),
    );
    failCtx.page.node.set(
      PDFName.of("Resources"),
      failCtx.pdfDoc.context.obj({ Font: failCtx.pdfDoc.context.obj({ F1: failType0Ref }) }),
    );
    const failReport = await auditPdfBytes(
      await failCtx.pdfDoc.save({ useObjectStreams: false }),
    );
    const failSummary = summarizeFontStatus(failReport);
    expect(failSummary.unembeddedCustomCount).toBe(1);
    expect(failSummary.unmappedCount).toBe(1);
    expect(failSummary.embeddingStatus).toBe("fail");
    expect(failSummary.toUnicodeStatus).toBe("fail");

    // 3. Standard 14 unembedded font (broken sample) -> embedding warn, ToUnicode pass
    const brokenReport = await auditPdfBytes(
      await buildBrokenInvoiceSamplePdf(),
      "broken-sample.pdf",
    );
    const brokenSummary = summarizeFontStatus(brokenReport);
    expect(brokenSummary.total).toBeGreaterThan(0);
    expect(brokenSummary.embeddingStatus).toBe("warn");
    expect(brokenSummary.toUnicodeStatus).toBe("pass");

    // 4. Custom /Differences without /ToUnicode -> warn embed (Std14), fail ToUnicode
    const diffCtx = await createTaggedBaseDoc();
    await diffCtx.pdfDoc.embedFont(StandardFonts.Helvetica);
    const diffRef = diffCtx.pdfDoc.context.register(
      diffCtx.pdfDoc.context.obj({
        Type: PDFName.of("Font"),
        Subtype: PDFName.of("Type1"),
        BaseFont: PDFName.of("Helvetica"),
        Encoding: diffCtx.pdfDoc.context.obj({
          Type: PDFName.of("Encoding"),
          BaseEncoding: PDFName.of("WinAnsiEncoding"),
          Differences: diffCtx.pdfDoc.context.obj([128, PDFName.of("Euro")]),
        }),
      }),
    );
    diffCtx.page.node.set(
      PDFName.of("Resources"),
      diffCtx.pdfDoc.context.obj({ Font: diffCtx.pdfDoc.context.obj({ F1: diffRef }) }),
    );
    const diffReport = await auditPdfBytes(
      await diffCtx.pdfDoc.save({ useObjectStreams: false }),
    );
    const diffSummary = summarizeFontStatus(diffReport);
    expect(diffSummary.embeddingStatus).toBe("warn");
    expect(diffSummary.toUnicodeStatus).toBe("fail");
  });

  it("provides font status fallback from rule issues and populates U3 i18n keys for all locales", () => {
    const fallbackReport: AuditReport = {
      generatedAt: "2026-12-28T00:00:00.000Z",
      engineVersion: "0.1.0",
      metadata: {
        fileName: "old.pdf",
        fileSizeBytes: 512,
        pageCount: 1,
        isTagged: true,
        markInfoMarked: true,
        hasStructTreeRoot: true,
        lang: "en-US",
        title: "Old",
        displayDocTitle: true,
        xmpPresent: true,
        pdfuaidPart: "1",
        pdfuaidConformance: null,
        xmpTitle: null,
        producer: null,
      },
      summary: {
        totalChecks: 2,
        fail: 2,
        warn: 0,
        pass: 0,
        score: 0,
        isCompliant: false,
        figuresTotal: 0,
        figuresMissingAlt: 0,
        tablesTotal: 0,
        headingsCount: 1,
        artifactsCount: 0,
        contrastChecked: false,
      },
      tagTree: [],
      flatReadingOrder: [],
      issues: [
        {
          id: "f1",
          ruleId: "PDFUA-FONT-001",
          standard: "PDF/UA-1",
          clause: "ISO 14289-1 §7.21.4",
          severity: "fail",
          category: "metadata",
          whatFailed: "Font missing",
          expected: "Embedded",
          fix: "Embed",
          message: "[PDFUA-FONT-001] — Font missing. Expected: Embedded. Fix: Embed.",
        },
        {
          id: "f2",
          ruleId: "PDFUA-FONT-002",
          standard: "PDF/UA-1",
          clause: "ISO 14289-1 §7.21.7",
          severity: "fail",
          category: "metadata",
          whatFailed: "No ToUnicode",
          expected: "ToUnicode",
          fix: "Export ToUnicode",
          message:
            "[PDFUA-FONT-002] — No ToUnicode. Expected: ToUnicode. Fix: Export ToUnicode.",
        },
      ],
      screenReaderFlow: [],
      missingAltFigures: [],
      pageSizes: [],
    };
    const fallbackSummary = summarizeFontStatus(fallbackReport);
    expect(fallbackSummary.embeddingStatus).toBe("fail");
    expect(fallbackSummary.toUnicodeStatus).toBe("fail");

    const requiredKeys = [
      "diagMalformedTitle",
      "diagEncryptedTitle",
      "diagScannedTitle",
      "diagQuickFixDisabled",
      "diagRemediationLabel",
      "highMemoryTitle",
      "highMemoryBody",
      "highMemoryConfirm",
      "highMemoryCancel",
      "metaFontEmbedding",
      "metaToUnicode",
      "fontInspectorHeading",
      "fontNoneFound",
      "fontEmbedded",
      "fontUnembedded",
      "fontStd14Warn",
      "fontUnicodeOk",
      "fontStdEncoding",
      "fontUnicodeMissing",
      "contrastAdvisoryLabel",
    ] as const;

    for (const loc of LOCALES) {
      for (const key of requiredKeys) {
        expect(UI_STRINGS[loc][key].length).toBeGreaterThan(0);
      }
    }
  });
});
