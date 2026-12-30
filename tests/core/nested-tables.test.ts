import { PDFBool, PDFDocument, PDFName, PDFString } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { auditPdfBytes } from "../../src/core/auditor";
import { buildXmpPacket } from "../../src/core/fixer";

async function buildNestedTablePdf(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([600, 800]);
  page.drawText("Nested table test", { x: 40, y: 740, size: 12 });
  page.node.set(PDFName.of("Tabs"), PDFName.of("S"));
  pdfDoc.setTitle("Nested Table Test", { showInWindowTitleBar: true });
  pdfDoc.catalog.set(PDFName.of("Lang"), PDFString.of("en-US"));
  pdfDoc.catalog.set(
    PDFName.of("MarkInfo"),
    pdfDoc.context.obj({ Marked: PDFBool.True }),
  );
  const xmp = buildXmpPacket({
    title: "Nested Table Test",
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
  const outerTableRef = pdfDoc.context.nextRef();
  const outerTrRef = pdfDoc.context.nextRef();
  const outerTdRef = pdfDoc.context.nextRef();
  const innerTableRef = pdfDoc.context.nextRef();
  const innerTrRef = pdfDoc.context.nextRef();
  const innerThRef = pdfDoc.context.nextRef();

  pdfDoc.context.assign(
    structRootRef,
    pdfDoc.context.obj({ Type: PDFName.of("StructTreeRoot"), K: [docRef] }),
  );
  pdfDoc.context.assign(
    docRef,
    pdfDoc.context.obj({
      Type: PDFName.of("StructElem"),
      S: PDFName.of("Document"),
      P: structRootRef,
      K: [outerTableRef],
    }),
  );
  pdfDoc.context.assign(
    outerTableRef,
    pdfDoc.context.obj({
      Type: PDFName.of("StructElem"),
      S: PDFName.of("Table"),
      P: docRef,
      Pg: page.ref,
      K: [outerTrRef],
    }),
  );
  pdfDoc.context.assign(
    outerTrRef,
    pdfDoc.context.obj({
      Type: PDFName.of("StructElem"),
      S: PDFName.of("TR"),
      P: outerTableRef,
      Pg: page.ref,
      K: [outerTdRef],
    }),
  );
  pdfDoc.context.assign(
    outerTdRef,
    pdfDoc.context.obj({
      Type: PDFName.of("StructElem"),
      S: PDFName.of("TD"),
      P: outerTrRef,
      Pg: page.ref,
      K: [innerTableRef],
    }),
  );
  pdfDoc.context.assign(
    innerTableRef,
    pdfDoc.context.obj({
      Type: PDFName.of("StructElem"),
      S: PDFName.of("Table"),
      P: outerTdRef,
      Pg: page.ref,
      K: [innerTrRef],
    }),
  );
  pdfDoc.context.assign(
    innerTrRef,
    pdfDoc.context.obj({
      Type: PDFName.of("StructElem"),
      S: PDFName.of("TR"),
      P: innerTableRef,
      Pg: page.ref,
      K: [innerThRef],
    }),
  );
  pdfDoc.context.assign(
    innerThRef,
    pdfDoc.context.obj({
      Type: PDFName.of("StructElem"),
      S: PDFName.of("TH"),
      P: innerTrRef,
      Pg: page.ref,
      A: pdfDoc.context.obj({
        O: PDFName.of("Table"),
        Scope: PDFName.of("Column"),
      }),
      ActualText: PDFString.of("Inner Header"),
    }),
  );
  pdfDoc.catalog.set(PDFName.of("StructTreeRoot"), structRootRef);

  return pdfDoc.save({ useObjectStreams: false });
}

describe("Table checks with nested tables", () => {
  it("does not count rows or headers of a nested /Table toward the outer /Table", async () => {
    const bytes = await buildNestedTablePdf();
    const report = await auditPdfBytes(bytes, "nested-table.pdf");

    const tblIssues = report.issues.filter((i) => i.ruleId === "PDFUA-TBL-002");
    // Outer table has 1 TR and 0 TH -> must FAIL PDFUA-TBL-002
    const outerFail = tblIssues.find((i) => i.severity === "fail");
    expect(outerFail).toBeDefined();
    expect(outerFail?.whatFailed).toContain("1 /TR row(s) but no /TH header cells");

    // Inner table has 1 TR and 1 TH -> must PASS PDFUA-TBL-002
    const innerPass = tblIssues.find((i) => i.severity === "pass");
    expect(innerPass).toBeDefined();
    expect(innerPass?.whatFailed).toContain("1 /TR row(s) and 1 /TH header cell(s)");
  });
});
