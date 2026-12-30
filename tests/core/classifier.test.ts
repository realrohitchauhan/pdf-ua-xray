import { PDFDocument, PDFName, PDFNumber, PDFString } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { auditPdfBytes } from "../../src/core/auditor";
import { classifyPdfBytes } from "../../src/core/classifier";
import { applyQuickFix } from "../../src/core/fixer";
import { buildCompliantSamplePdf } from "../../src/core/samples";

const MESSAGE_FORMAT = /^\[[A-Z0-9-]+\] — .+\. Expected: .+\. Fix: .+\.$/;

async function buildUntaggedTextPdf(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([400, 300]);
  page.drawText("Untagged plain text document without StructTreeRoot.", {
    x: 40,
    y: 240,
    size: 12,
  });
  return pdfDoc.save({ useObjectStreams: false });
}

async function buildScannedImageOnlyPdf(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595, 842]);

  const imageStream = pdfDoc.context.stream(new Uint8Array([255, 255, 255]), {
    Type: "XObject",
    Subtype: "Image",
    Width: 1,
    Height: 1,
    ColorSpace: "DeviceRGB",
    BitsPerComponent: 8,
  });
  const imageRef = pdfDoc.context.register(imageStream);
  page.node.setXObject(PDFName.of("Im1"), imageRef);

  const contentStream = pdfDoc.context.stream("q 595 0 0 842 0 0 cm /Im1 Do Q");
  const contentRef = pdfDoc.context.register(contentStream);
  page.node.set(PDFName.of("Contents"), contentRef);

  return pdfDoc.save({ useObjectStreams: false });
}

async function buildSyntheticEncryptedPdf(permissionsP: number): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.addPage([400, 300]);

  const encryptDict = pdfDoc.context.obj({
    Filter: PDFName.of("Standard"),
    V: PDFNumber.of(2),
    R: PDFNumber.of(3),
    Length: PDFNumber.of(128),
    P: PDFNumber.of(permissionsP),
    O: PDFString.of("0123456789abcdef0123456789abcdef"),
    U: PDFString.of("fedcba9876543210fedcba9876543210"),
  });
  const encryptRef = pdfDoc.context.register(encryptDict);
  pdfDoc.context.trailerInfo.Encrypt = encryptRef;

  return pdfDoc.save({ useObjectStreams: false });
}

describe("C1 Pre-Audit PDF Edge-Case Classifier", () => {
  it("classifies empty and non-PDF bytes as malformed (PDFUA-PARSE-001) without throwing", async () => {
    const emptyReport = await auditPdfBytes(new Uint8Array(0), "empty.pdf");
    expect(emptyReport.classification?.kind).toBe("malformed");
    expect(emptyReport.metadata.isMalformed).toBe(true);
    expect(emptyReport.metadata.quickFixSupported).toBe(false);
    expect(emptyReport.summary.isCompliant).toBe(false);
    expect(emptyReport.issues[0]?.ruleId).toBe("PDFUA-PARSE-001");
    expect(emptyReport.issues[0]?.message).toMatch(MESSAGE_FORMAT);

    const garbageBytes = new TextEncoder().encode("<html><body>Not a PDF</body></html>");
    const nonPdfReport = await auditPdfBytes(garbageBytes, "not-a-pdf.pdf");
    expect(nonPdfReport.classification?.kind).toBe("malformed");
    expect(nonPdfReport.classification?.hasPdfHeader).toBe(false);
    expect(nonPdfReport.issues[0]?.ruleId).toBe("PDFUA-PARSE-001");
    expect(nonPdfReport.issues[0]?.message).toMatch(MESSAGE_FORMAT);
  });

  it("classifies a corrupted PDF with %PDF- header and broken xref as malformed (PDFUA-PARSE-001)", async () => {
    const corruptBytes = new TextEncoder().encode(
      "%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\nxref\nBROKEN_XREF\n%%EOF\n",
    );
    const report = await auditPdfBytes(corruptBytes, "corrupt.pdf");

    expect(report.classification?.kind).toBe("malformed");
    expect(report.classification?.hasPdfHeader).toBe(true);
    expect(report.metadata.isMalformed).toBe(true);
    expect(report.metadata.quickFixSupported).toBe(false);
    expect(report.summary.isCompliant).toBe(false);
    expect(report.issues[0]?.ruleId).toBe("PDFUA-PARSE-001");
    expect(report.issues[0]?.message).toMatch(MESSAGE_FORMAT);
  });

  it("detects encrypted PDFs with restricted extraction bits (PDFUA-SEC-001) and blocks Quick-Fix", async () => {
    // -3904 has bit 10 (512) cleared -> accessibility extraction disallowed
    const encryptedBytes = await buildSyntheticEncryptedPdf(-3904);
    const report = await auditPdfBytes(encryptedBytes, "locked.pdf");

    expect(report.classification?.kind).toBe("encrypted");
    expect(report.classification?.isEncrypted).toBe(true);
    expect(report.classification?.accessibilityExtractionAllowed).toBe(false);
    expect(report.metadata.isEncrypted).toBe(true);
    expect(report.metadata.quickFixSupported).toBe(false);
    expect(report.summary.isCompliant).toBe(false);
    expect(report.issues[0]?.ruleId).toBe("PDFUA-SEC-001");
    expect(report.issues[0]?.category).toBe("security");
    expect(report.issues[0]?.message).toMatch(MESSAGE_FORMAT);

    await expect(
      applyQuickFix(encryptedBytes, { title: "Should Fail", lang: "en-US" }),
    ).rejects.toThrow(/encrypted/i);
  });

  it("detects scanned image-only PDFs with zero text operators (PDFUA-SCAN-001)", async () => {
    const scannedBytes = await buildScannedImageOnlyPdf();
    const report = await auditPdfBytes(scannedBytes, "scanned.pdf");

    expect(report.classification?.kind).toBe("scanned");
    expect(report.classification?.isScannedImageOnly).toBe(true);
    expect(report.classification?.hasExtractableText).toBe(false);
    expect(report.classification?.imageXObjectCount).toBe(1);
    expect(report.metadata.isScannedImageOnly).toBe(true);
    expect(report.metadata.quickFixSupported).toBe(false);
    expect(report.summary.isCompliant).toBe(false);

    const ruleIds = report.issues.map((i) => i.ruleId);
    expect(ruleIds).toContain("PDFUA-SCAN-001");
    expect(ruleIds).toContain("PDFUA-TAG-001");
    for (const issue of report.issues) {
      expect(issue.message).toMatch(MESSAGE_FORMAT);
    }
  });

  it("distinguishes untagged text PDFs from scanned PDFs and classifies compliant PDFs as valid", async () => {
    const untaggedBytes = await buildUntaggedTextPdf();
    const untaggedClass = await classifyPdfBytes(untaggedBytes);
    expect(untaggedClass.kind).toBe("valid");
    expect(untaggedClass.hasExtractableText).toBe(true);
    expect(untaggedClass.isScannedImageOnly).toBe(false);
    expect(untaggedClass.quickFixSupported).toBe(true);

    const untaggedReport = await auditPdfBytes(untaggedBytes, "untagged.pdf");
    expect(untaggedReport.metadata.isTagged).toBe(false);
    expect(untaggedReport.metadata.isScannedImageOnly).toBe(false);
    expect(untaggedReport.issues.some((i) => i.ruleId === "PDFUA-SCAN-001")).toBe(false);
    expect(untaggedReport.issues.some((i) => i.ruleId === "PDFUA-TAG-001" && i.severity === "fail")).toBe(true);

    const compliantBytes = await buildCompliantSamplePdf();
    const compliantReport = await auditPdfBytes(compliantBytes, "compliant.pdf");
    expect(compliantReport.classification?.kind).toBe("valid");
    expect(compliantReport.classification?.hasExtractableText).toBe(true);
    expect(compliantReport.metadata.isEncrypted).toBe(false);
    expect(compliantReport.metadata.isScannedImageOnly).toBe(false);
    expect(compliantReport.metadata.isMalformed).toBe(false);
    expect(compliantReport.metadata.quickFixSupported).toBe(true);
  });

  it("recognizes extractable text inside Form XObjects and does not misclassify as scanned", async () => {
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([400, 400]);

    const imgStream = pdfDoc.context.stream(new Uint8Array([0, 128, 255]), {
      Type: "XObject",
      Subtype: "Image",
      Width: 1,
      Height: 1,
      ColorSpace: PDFName.of("DeviceRGB"),
      BitsPerComponent: 8,
    });
    const imgRef = pdfDoc.context.register(imgStream);

    const formStream = pdfDoc.context.stream(
      new TextEncoder().encode("BT /F1 12 Tf 40 300 Td (Hello from Form XObject) Tj ET"),
      {
        Type: "XObject",
        Subtype: "Form",
        BBox: pdfDoc.context.obj([0, 0, 400, 400]),
      },
    );
    const formRef = pdfDoc.context.register(formStream);

    page.node.set(
      PDFName.of("Resources"),
      pdfDoc.context.obj({
        XObject: pdfDoc.context.obj({
          Im1: imgRef,
          Fm1: formRef,
        }),
      }),
    );
    const contentRef = pdfDoc.context.register(
      pdfDoc.context.stream(new TextEncoder().encode("q 100 0 0 100 10 10 cm /Im1 Do Q /Fm1 Do")),
    );
    page.node.set(PDFName.of("Contents"), contentRef);

    const bytes = await pdfDoc.save({ useObjectStreams: false });
    const classification = await classifyPdfBytes(bytes);
    expect(classification.kind).toBe("valid");
    expect(classification.hasExtractableText).toBe(true);
    expect(classification.isScannedImageOnly).toBe(false);

    const report = await auditPdfBytes(bytes, "form-xobject-text.pdf");
    expect(report.issues.some((i) => i.ruleId === "PDFUA-SCAN-001")).toBe(false);
  });
});
