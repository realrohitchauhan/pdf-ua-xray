import { PDFBool, PDFDocument, PDFName, PDFString } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { auditPdfBytes } from "../../src/core/auditor";
import { buildXmpPacket } from "../../src/core/fixer";

const MESSAGE_FORMAT = /^\[[A-Z0-9-]+\] — .+\. Expected: .+\. Fix: .+\.$/;

async function buildCustomTagPdf(withRoleMap: boolean): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([600, 800]);
  page.drawText("RoleMap test", { x: 40, y: 740, size: 12 });
  page.node.set(PDFName.of("Tabs"), PDFName.of("S"));
  pdfDoc.setTitle("RoleMap Test", { showInWindowTitleBar: true });
  pdfDoc.catalog.set(PDFName.of("Lang"), PDFString.of("en-US"));
  pdfDoc.catalog.set(
    PDFName.of("MarkInfo"),
    pdfDoc.context.obj({ Marked: PDFBool.True }),
  );
  const xmp = buildXmpPacket({
    title: "RoleMap Test",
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

  const structRootRef = pdfDoc.context.nextRef();
  const docRef = pdfDoc.context.nextRef();
  const h1Ref = pdfDoc.context.nextRef();
  const customRef = pdfDoc.context.nextRef();

  const structRootDict = pdfDoc.context.obj({
    Type: PDFName.of("StructTreeRoot"),
    K: [docRef],
  });
  if (withRoleMap) {
    structRootDict.set(
      PDFName.of("RoleMap"),
      pdfDoc.context.obj({ CustomCallout: PDFName.of("Div") }),
    );
  }
  pdfDoc.context.assign(structRootRef, structRootDict);
  pdfDoc.context.assign(
    docRef,
    pdfDoc.context.obj({
      Type: PDFName.of("StructElem"),
      S: PDFName.of("Document"),
      P: structRootRef,
      K: [h1Ref, customRef],
    }),
  );
  pdfDoc.context.assign(
    h1Ref,
    pdfDoc.context.obj({
      Type: PDFName.of("StructElem"),
      S: PDFName.of("H1"),
      P: docRef,
      Pg: page.ref,
      ActualText: PDFString.of("Title"),
    }),
  );
  pdfDoc.context.assign(
    customRef,
    pdfDoc.context.obj({
      Type: PDFName.of("StructElem"),
      S: PDFName.of("CustomCallout"),
      P: docRef,
      Pg: page.ref,
      ActualText: PDFString.of("Callout body"),
    }),
  );
  pdfDoc.catalog.set(PDFName.of("StructTreeRoot"), structRootRef);

  return pdfDoc.save({ useObjectStreams: false });
}

describe("RoleMap check for non-standard structure types", () => {
  it("reports non-standard structure types with no RoleMap entry (PDFUA-ROLE-001)", async () => {
    const unmappedBytes = await buildCustomTagPdf(false);
    const report = await auditPdfBytes(unmappedBytes, "unmapped-role.pdf");

    const roleFail = report.issues.find(
      (i) => i.ruleId === "PDFUA-ROLE-001" && i.severity === "fail",
    );
    expect(roleFail).toBeDefined();
    expect(roleFail?.whatFailed).toContain("CustomCallout");
    expect(roleFail?.message).toMatch(MESSAGE_FORMAT);
    expect(report.summary.isCompliant).toBe(false);

    const mappedBytes = await buildCustomTagPdf(true);
    const mappedReport = await auditPdfBytes(mappedBytes, "mapped-role.pdf");
    expect(
      mappedReport.issues.some(
        (i) => i.ruleId === "PDFUA-ROLE-001" && i.severity === "fail",
      ),
    ).toBe(false);
    expect(mappedReport.summary.isCompliant).toBe(true);
  });
});
