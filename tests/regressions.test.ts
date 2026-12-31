import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName, StandardFonts } from "pdf-lib";
import { applyQuickFix } from "../src/core/fixer";
import { auditPdfBytes } from "../src/core/auditor";

async function make(children?: (d: PDFDocument) => unknown[]) {
  const d = await PDFDocument.create();
  d.addPage().drawText("Hello", { font: await d.embedFont(StandardFonts.Helvetica), x: 50, y: 700 });
  if (children) {
    const root = d.context.obj({ Type: "StructTreeRoot" });
    root.set(PDFName.of("K"), d.context.obj(children(d) as never));
    d.catalog.set(PDFName.of("StructTreeRoot"), d.context.register(root));
  }
  return d;
}
const el = (d: PDFDocument, S: string, K: unknown[] = []) => d.context.register(d.context.obj({ S, K } as never));

describe("regressions", () => {
  it.each(["बिक्री का चार्ट", "Sales (2026) :-)", "a ) b \\", "Größe €"])("keeps alt text %s", async (alt) => {
    const bytes = await (await make((d) => [el(d, "Figure")])).save();
    const report = await auditPdfBytes(await applyQuickFix(bytes, { altTexts: { "tag-0": alt } }));
    expect(report.tagTree[0]?.alt).toBe(alt);
  });

  it("does not claim PDF/UA while other checks fail", async () => {
    const out = await applyQuickFix(await (await make()).save(), { title: "t", lang: "en", setPdfuaidPart1: true });
    expect((await auditPdfBytes(out)).metadata.pdfuaidPart).toBeNull();
  });

  it("keeps existing XMP properties", async () => {
    const d = await make();
    const xmp = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="r"><rdf:Description rdf:about="" xmlns:pdfaid="a"><pdfaid:part>2</pdfaid:part></rdf:Description></rdf:RDF></x:xmpmeta>';
    d.catalog.set(PDFName.of("Metadata"), d.context.register(d.context.stream(xmp, { Type: "Metadata", Subtype: "XML" })));
    const out = await applyQuickFix(await d.save(), { title: "t", setPdfuaidPart1: true });
    const doc = await PDFDocument.load(out);
    const stream = doc.catalog.lookup(PDFName.of("Metadata")) as unknown as { contents: Uint8Array };
    expect(new TextDecoder().decode(stream.contents)).toContain("<pdfaid:part>2</pdfaid:part>");
  });

  it("does not borrow headers from a nested table", async () => {
    const bytes = await (await make((d) => [
      el(d, "Table", [el(d, "TR", [el(d, "TD", [el(d, "Table", [el(d, "TR", [el(d, "TH")])])])])]),
    ])).save();
    const report = await auditPdfBytes(bytes);
    expect(report.issues.some((i) => i.ruleId === "PDFUA-TBL-002" && i.severity === "fail")).toBe(true);
  });

  it("flags an unmapped custom role", async () => {
    const report = await auditPdfBytes(await (await make((d) => [el(d, "Zebra")])).save());
    expect(report.issues.some((i) => i.ruleId === "PDFUA-TAG-003")).toBe(true);
  });

  it("treats text inside a Form XObject as text", async () => {
    const src = await make();
    const d = await PDFDocument.create();
    const [form] = await d.embedPdf(await src.save());
    const png = await d.embedPng(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAX+XDSgAAAABJRU5ErkJggg==", "base64"));
    const page = d.addPage();
    page.drawPage(form!);
    page.drawImage(png, { x: 0, y: 0 });
    expect((await auditPdfBytes(await d.save())).metadata.isScannedImageOnly).toBe(false);
  });

  it("ignores empty unsigned signature fields but flags signed AcroForm /Sig fields", async () => {
    const emptyDoc = await make();
    const emptySigField = emptyDoc.context.register(
      emptyDoc.context.obj({ Type: "Annot", Subtype: "Widget", FT: "Sig", T: "Approval" }),
    );
    emptyDoc.catalog.set(
      PDFName.of("AcroForm"),
      emptyDoc.context.register(emptyDoc.context.obj({ Fields: [emptySigField] })),
    );
    const unsignedReport = await auditPdfBytes(await emptyDoc.save());
    expect(unsignedReport.metadata.hasDigitalSignature).toBe(false);

    const signedDoc = await make();
    const sigValue = signedDoc.context.register(
      signedDoc.context.obj({ Type: "Sig", SubFilter: "adbe.pkcs7.detached", ByteRange: [0, 10, 20, 30] }),
    );
    const signedField = signedDoc.context.register(
      signedDoc.context.obj({ Type: "Annot", Subtype: "Widget", FT: "Sig", T: "Approval", V: sigValue }),
    );
    signedDoc.catalog.set(
      PDFName.of("AcroForm"),
      signedDoc.context.register(signedDoc.context.obj({ Fields: [signedField] })),
    );
    const signedReport = await auditPdfBytes(await signedDoc.save());
    expect(signedReport.metadata.hasDigitalSignature).toBe(true);
    expect(signedReport.classification?.hasDigitalSignature).toBe(true);
  });

  it("flags DocMDP signed /Perms dictionaries without looping on cyclic /Kids", async () => {
    const d = await make();
    const sigVal = d.context.register(d.context.obj({ Type: "Sig", ByteRange: [0, 1, 2, 3] }));
    d.catalog.set(PDFName.of("Perms"), d.context.register(d.context.obj({ DocMDP: sigVal })));
    const kidDict = d.context.obj({ T: "Nested" });
    const kidRef = d.context.register(kidDict);
    kidDict.set(PDFName.of("Kids"), d.context.obj([kidRef]));
    d.catalog.set(PDFName.of("AcroForm"), d.context.register(d.context.obj({ Fields: [kidRef] })));
    const report = await auditPdfBytes(await d.save());
    expect(report.metadata.hasDigitalSignature).toBe(true);
  });
});
