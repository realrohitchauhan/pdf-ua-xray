import {
  PDFBool,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFString,
  StandardFonts,
  rgb,
} from "pdf-lib";
import { buildXmpPacket } from "./fixer";

export interface SamplePdfDescriptor {
  id: "compliant" | "broken-invoice";
  fileName: string;
  labelKey: "sampleCompliant" | "sampleBroken";
  build: () => Promise<Uint8Array>;
}

function makeStructElement(
  pdfDoc: PDFDocument,
  opts: {
    type: string;
    pageRef: PDFRef;
    parentRef: PDFRef;
    title?: string;
    alt?: string;
    actualText?: string;
    bbox?: [number, number, number, number];
    scope?: "Column" | "Row" | "Both";
    kids?: PDFRef[];
  },
): PDFRef {
  const dict = pdfDoc.context.obj({
    Type: PDFName.of("StructElem"),
    S: PDFName.of(opts.type),
    P: opts.parentRef,
    Pg: opts.pageRef,
  });

  if (opts.title) dict.set(PDFName.of("T"), PDFString.of(opts.title));
  if (opts.alt !== undefined) dict.set(PDFName.of("Alt"), PDFString.of(opts.alt));
  if (opts.actualText) {
    dict.set(PDFName.of("ActualText"), PDFString.of(opts.actualText));
  }
  const attrs: PDFDict[] = [];
  if (opts.bbox) {
    const [x0, y0, x1, y1] = opts.bbox;
    attrs.push(
      pdfDoc.context.obj({
        O: PDFName.of("Layout"),
        BBox: pdfDoc.context.obj([
          PDFNumber.of(x0),
          PDFNumber.of(y0),
          PDFNumber.of(x1),
          PDFNumber.of(y1),
        ]),
      }),
    );
  }
  if (opts.scope) {
    attrs.push(
      pdfDoc.context.obj({
        O: PDFName.of("Table"),
        Scope: PDFName.of(opts.scope),
      }),
    );
  }
  if (attrs.length === 1) {
    dict.set(PDFName.of("A"), attrs[0]);
  } else if (attrs.length > 1) {
    dict.set(PDFName.of("A"), pdfDoc.context.obj(attrs));
  }
  if (opts.kids && opts.kids.length > 0) {
    dict.set(PDFName.of("K"), pdfDoc.context.obj(opts.kids));
  }

  return pdfDoc.context.register(dict);
}

/**
 * Generates DEMO Sample 1: A compliant tagged PDF/UA-1 brief
 * ("European Accessibility Act — Executive Brief") with valid /Lang, DisplayDocTitle,
 * XMP pdfuaid:part=1, logical H1->H2 hierarchy, /Figure with /Alt, /Artifact divider,
 * and structured /Table with /TR + /TH + /TD.
 */
export async function buildCompliantSamplePdf(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const page = pdfDoc.addPage([595.28, 841.89]); // A4 portrait
  page.node.set(PDFName.of("Tabs"), PDFName.of("S"));
  const { width, height } = page.getSize();
  const margin = 48;

  // Color palette matching print-preflight styling
  const ink = rgb(0.06, 0.09, 0.16);
  const slate = rgb(0.2, 0.25, 0.33);
  const muted = rgb(0.31, 0.36, 0.43); // ~6.4:1 contrast on white
  const cobalt = rgb(0.11, 0.31, 0.85);
  const hairline = rgb(0.8, 0.84, 0.88);
  const softBg = rgb(0.95, 0.97, 0.99);

  // Top cobalt accent rule (Artifact)
  page.drawRectangle({
    x: 0,
    y: height - 8,
    width,
    height: 8,
    color: cobalt,
  });

  // Header metadata line
  page.drawText("DEMO  ·  ISO 14289-1 (PDF/UA-1) REFERENCE DOCUMENT", {
    x: margin,
    y: height - 46,
    size: 8.5,
    font: fontBold,
    color: cobalt,
  });

  // H1 Title
  const h1Text = "European Accessibility Act — Executive Brief";
  page.drawText(h1Text, {
    x: margin,
    y: height - 80,
    size: 20,
    font: fontBold,
    color: ink,
  });

  // Lead paragraph
  const p1Text =
    "This tagged PDF/UA-1 sample passes metadata, heading order, alternative text, table header, and WCAG 2.2 AA contrast checks locally inside your browser.";
  page.drawText(p1Text.slice(0, 88), {
    x: margin,
    y: height - 112,
    size: 10.5,
    font: fontRegular,
    color: slate,
  });
  page.drawText(p1Text.slice(88), {
    x: margin,
    y: height - 127,
    size: 10.5,
    font: fontRegular,
    color: slate,
  });

  // Decorative divider (Artifact)
  page.drawLine({
    start: { x: margin, y: height - 148 },
    end: { x: width - margin, y: height - 148 },
    thickness: 1,
    color: hairline,
  });

  // H2: Readiness Diagram
  const h2Diagram = "1. Preflight Verification Architecture";
  page.drawText(h2Diagram, {
    x: margin,
    y: height - 180,
    size: 13.5,
    font: fontBold,
    color: ink,
  });

  // Vector Figure box
  const figX = margin;
  const figY = height - 310;
  const figW = width - margin * 2;
  const figH = 112;
  page.drawRectangle({
    x: figX,
    y: figY,
    width: figW,
    height: figH,
    color: softBg,
    borderColor: hairline,
    borderWidth: 1,
  });

  const nodes = [
    { x: figX + 26, label: "LOCAL PDF", sub: "Bytes in RAM" },
    { x: figX + 188, label: "TAG PARSER", sub: "StructTreeRoot" },
    { x: figX + 350, label: "AUDIT REPORT", sub: "EAA / PDF/UA-1" },
  ];
  nodes.forEach((n, i) => {
    page.drawRectangle({
      x: n.x,
      y: figY + 28,
      width: 122,
      height: 54,
      color: rgb(1, 1, 1),
      borderColor: cobalt,
      borderWidth: 1,
    });
    page.drawText(n.label, {
      x: n.x + 14,
      y: figY + 58,
      size: 9.5,
      font: fontBold,
      color: ink,
    });
    page.drawText(n.sub, {
      x: n.x + 14,
      y: figY + 42,
      size: 8.5,
      font: fontRegular,
      color: muted,
    });
    if (i < 2) {
      page.drawLine({
        start: { x: n.x + 122, y: figY + 55 },
        end: { x: n.x + 162, y: figY + 55 },
        thickness: 1.5,
        color: cobalt,
      });
    }
  });

  // H2: Compliance Matrix Table
  const h2Table = "2. Control Summary Matrix";
  page.drawText(h2Table, {
    x: margin,
    y: height - 350,
    size: 13.5,
    font: fontBold,
    color: ink,
  });

  const tableTop = height - 372;
  const colX = [margin, margin + 150, margin + 360];
  const rowH = 28;
  const rows = [
    ["Control Area", "Standard Clause", "Status"],
    ["Tagged Structure", "ISO 14289-1 §7.1", "Verified"],
    ["Document Language", "ISO 14289-1 §7.2 (en-US)", "Verified"],
    ["Alternative Text", "ISO 14289-1 §7.3 (/Alt)", "Verified"],
    ["Text Contrast", "WCAG 2.2 AA SC 1.4.3", "Verified"],
  ];

  rows.forEach((row, rIdx) => {
    const ry = tableTop - (rIdx + 1) * rowH;
    page.drawRectangle({
      x: margin,
      y: ry,
      width: figW,
      height: rowH,
      color: rIdx === 0 ? slate : rIdx % 2 === 0 ? softBg : rgb(1, 1, 1),
      borderColor: hairline,
      borderWidth: 0.75,
    });
    row.forEach((cell, cIdx) => {
      page.drawText(cell, {
        x: colX[cIdx] + 10,
        y: ry + 10,
        size: 9.5,
        font: rIdx === 0 ? fontBold : fontRegular,
        color: rIdx === 0 ? rgb(1, 1, 1) : ink,
      });
    });
  });

  // Closing paragraph
  const closingText =
    "All checks operate strictly client-side with zero uploads, zero telemetry, and reproducible JSON/HTML exports.";
  page.drawText(closingText, {
    x: margin,
    y: height - 552,
    size: 9.5,
    font: fontRegular,
    color: muted,
  });

  // High-contrast footer
  page.drawText("DEMO-compliant-eu-accessibility-brief.pdf  |  Page 1 of 1", {
    x: margin,
    y: 36,
    size: 8.5,
    font: fontRegular,
    color: muted,
  });

  // Metadata + ViewerPreferences + MarkInfo + XMP
  const docTitle = "European Accessibility Act — Executive Brief (DEMO)";
  pdfDoc.setTitle(docTitle, { showInWindowTitleBar: true });
  pdfDoc.setProducer("PDF-UA X-Ray Demo Generator");
  pdfDoc.setCreator("PDF-UA X-Ray");
  pdfDoc.catalog.set(PDFName.of("Lang"), PDFString.of("en-US"));
  pdfDoc.catalog.set(
    PDFName.of("MarkInfo"),
    pdfDoc.context.obj({ Marked: PDFBool.True }),
  );
  pdfDoc.catalog.set(
    PDFName.of("ViewerPreferences"),
    pdfDoc.context.obj({ DisplayDocTitle: PDFBool.True }),
  );

  const xmp = buildXmpPacket({
    title: docTitle,
    lang: "en-US",
    pdfuaidPart: "1",
    producer: "PDF-UA X-Ray Demo Generator",
  });
  const xmpStream = pdfDoc.context.stream(new TextEncoder().encode(xmp), {
    Type: "Metadata",
    Subtype: "XML",
  });
  pdfDoc.catalog.set(PDFName.of("Metadata"), pdfDoc.context.register(xmpStream));

  // Build /StructTreeRoot
  const structRootDict = pdfDoc.context.obj({
    Type: PDFName.of("StructTreeRoot"),
  });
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

  const h1Ref = makeStructElement(pdfDoc, {
    type: "H1",
    pageRef: page.ref,
    parentRef: docRef,
    actualText: h1Text,
    bbox: [margin, height - 92, width - margin, height - 60],
  });
  const p1Ref = makeStructElement(pdfDoc, {
    type: "P",
    pageRef: page.ref,
    parentRef: docRef,
    actualText: p1Text,
    bbox: [margin, height - 134, width - margin, height - 102],
  });
  const artRef = makeStructElement(pdfDoc, {
    type: "Artifact",
    pageRef: page.ref,
    parentRef: docRef,
    title: "Decorative horizontal divider",
    bbox: [margin, height - 152, width - margin, height - 144],
  });
  const h2DiagRef = makeStructElement(pdfDoc, {
    type: "H2",
    pageRef: page.ref,
    parentRef: docRef,
    actualText: h2Diagram,
    bbox: [margin, height - 188, width - margin, height - 166],
  });
  const figRef = makeStructElement(pdfDoc, {
    type: "Figure",
    pageRef: page.ref,
    parentRef: docRef,
    title: "Preflight architecture flow diagram",
    alt: "Three-step client-side pipeline diagram: Local PDF bytes in RAM flow into the StructTreeRoot Tag Parser and produce the EAA and PDF/UA-1 Audit Report.",
    bbox: [figX, figY, figX + figW, figY + figH],
  });
  const h2TblRef = makeStructElement(pdfDoc, {
    type: "H2",
    pageRef: page.ref,
    parentRef: docRef,
    actualText: h2Table,
    bbox: [margin, height - 358, width - margin, height - 336],
  });

  // Table -> TR -> TH / TD
  const tblDict = pdfDoc.context.obj({
    Type: PDFName.of("StructElem"),
    S: PDFName.of("Table"),
    P: docRef,
    Pg: page.ref,
    A: pdfDoc.context.obj({
      O: PDFName.of("Layout"),
      BBox: pdfDoc.context.obj([
        PDFNumber.of(margin),
        PDFNumber.of(tableTop - rows.length * rowH),
        PDFNumber.of(margin + figW),
        PDFNumber.of(tableTop),
      ]),
    }),
  });
  const tblRef = pdfDoc.context.register(tblDict);

  const trRefs = rows.map((row, rIdx) => {
    const ry = tableTop - (rIdx + 1) * rowH;
    const trDict = pdfDoc.context.obj({
      Type: PDFName.of("StructElem"),
      S: PDFName.of("TR"),
      P: tblRef,
      Pg: page.ref,
    });
    const trRef = pdfDoc.context.register(trDict);

    const cellRefs = row.map((cellText, cIdx) => {
      const nextX = cIdx < 2 ? colX[cIdx + 1] : margin + figW;
      return makeStructElement(pdfDoc, {
        type: rIdx === 0 ? "TH" : "TD",
        pageRef: page.ref,
        parentRef: trRef,
        actualText: cellText,
        bbox: [colX[cIdx], ry, nextX, ry + rowH],
        scope: rIdx === 0 ? "Column" : undefined,
      });
    });

    trDict.set(PDFName.of("K"), pdfDoc.context.obj(cellRefs));
    return trRef;
  });
  tblDict.set(PDFName.of("K"), pdfDoc.context.obj(trRefs));

  const p2Ref = makeStructElement(pdfDoc, {
    type: "P",
    pageRef: page.ref,
    parentRef: docRef,
    actualText: closingText,
    bbox: [margin, height - 562, width - margin, height - 540],
  });

  docDict.set(
    PDFName.of("K"),
    pdfDoc.context.obj([
      h1Ref,
      p1Ref,
      artRef,
      h2DiagRef,
      figRef,
      h2TblRef,
      tblRef,
      p2Ref,
    ]),
  );

  return pdfDoc.save({ useObjectStreams: false });
}

/**
 * Generates DEMO Sample 2: A broken corporate invoice PDF intentionally missing:
 * - /Lang catalog language
 * - DisplayDocTitle & Document Title
 * - XMP pdfuaid:part=1
 * - /Alt text on the company logo /Figure (while marking a divider as /Artifact)
 * - Proper heading order (skips H1 -> H3)
 * - /TH table header cells (only /TD cells inside /TR)
 * - WCAG 2.2 AA contrast on footer text (light gray #9CA3AF on white)
 */
export async function buildBrokenInvoiceSamplePdf(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const page = pdfDoc.addPage([595.28, 841.89]);
  const { width, height } = page.getSize();
  const margin = 48;

  const ink = rgb(0.08, 0.11, 0.17);
  const slate = rgb(0.24, 0.29, 0.36);
  const hairline = rgb(0.82, 0.85, 0.89);
  const brandRed = rgb(0.72, 0.13, 0.13);
  const lowContrastGray = rgb(0.65, 0.69, 0.74); // ~2.4:1 contrast — fails WCAG 2.2 AA!

  // Top bar
  page.drawText("DEMO SAMPLE  ·  INTENTIONALLY NON-COMPLIANT INVOICE", {
    x: margin,
    y: height - 42,
    size: 8.5,
    font: fontBold,
    color: brandRed,
  });

  // Company logo mark (Figure missing /Alt)
  const logoX = width - margin - 130;
  const logoY = height - 108;
  page.drawRectangle({
    x: logoX,
    y: logoY,
    width: 130,
    height: 44,
    color: rgb(0.95, 0.96, 0.98),
    borderColor: slate,
    borderWidth: 1,
  });
  page.drawRectangle({
    x: logoX + 10,
    y: logoY + 11,
    width: 22,
    height: 22,
    color: rgb(0.11, 0.31, 0.85),
  });
  page.drawText("NORTHWIND", {
    x: logoX + 40,
    y: logoY + 23,
    size: 10,
    font: fontBold,
    color: ink,
  });
  page.drawText("LOGISTICS GMBH", {
    x: logoX + 40,
    y: logoY + 12,
    size: 7.5,
    font: fontRegular,
    color: slate,
  });

  // H1 Title
  const h1Text = "INVOICE #INV-2026-0419";
  page.drawText(h1Text, {
    x: margin,
    y: height - 86,
    size: 22,
    font: fontBold,
    color: ink,
  });

  const billMeta = "Issued: 2026-12-20   |   Due: 2027-01-19   |   Customer: Acme Retail AG";
  page.drawText(billMeta, {
    x: margin,
    y: height - 112,
    size: 9.5,
    font: fontRegular,
    color: slate,
  });

  // Decorative divider (Artifact — must NOT be flagged)
  page.drawLine({
    start: { x: margin, y: height - 134 },
    end: { x: width - margin, y: height - 134 },
    thickness: 1,
    color: hairline,
  });

  // Skipped heading: H1 -> H3!
  const h3Text = "Line Items & Charges";
  page.drawText(h3Text, {
    x: margin,
    y: height - 172,
    size: 13,
    font: fontBold,
    color: ink,
  });

  // Invoice Table (all TD cells, missing TH!)
  const tableTop = height - 196;
  const tblW = width - margin * 2;
  const colX = [margin, margin + 260, margin + 350, margin + 425];
  const rowH = 28;
  const rows = [
    ["Description", "Qty", "Unit", "Total"],
    ["EU Freight Forwarding (BER -> PAR)", "2", "EUR 840", "EUR 1,680"],
    ["Cold-Chain Pallet Handling", "4", "EUR 125", "EUR 500"],
    ["Customs Documentation Fee", "1", "EUR 180", "EUR 180"],
  ];

  rows.forEach((row, rIdx) => {
    const ry = tableTop - (rIdx + 1) * rowH;
    page.drawRectangle({
      x: margin,
      y: ry,
      width: tblW,
      height: rowH,
      color: rIdx === 0 ? rgb(0.93, 0.95, 0.97) : rgb(1, 1, 1),
      borderColor: hairline,
      borderWidth: 0.75,
    });
    row.forEach((cell, cIdx) => {
      page.drawText(cell, {
        x: colX[cIdx] + 8,
        y: ry + 10,
        size: 9.5,
        font: rIdx === 0 ? fontBold : fontRegular,
        color: ink,
      });
    });
  });

  const totalLine = "Amount Due (incl. 19% VAT): EUR 2,808.40";
  page.drawText(totalLine, {
    x: margin + 240,
    y: tableTop - rows.length * rowH - 30,
    size: 11.5,
    font: fontBold,
    color: ink,
  });

  // Low-contrast payment note to trigger WCAG 2.2 AA canvas contrast check
  const lowContrastText =
    "Wire payment within 30 days to IBAN DE89 3704 0044 0532 0130 00 citing INV-2026-0419.";
  page.drawText(lowContrastText, {
    x: margin,
    y: 120,
    size: 9,
    font: fontRegular,
    color: lowContrastGray,
  });

  page.drawText("DEMO-broken-corporate-invoice.pdf  |  Missing Lang, Title, XMP, Alt, TH", {
    x: margin,
    y: 36,
    size: 8.5,
    font: fontRegular,
    color: lowContrastGray,
  });

  // Intentionally omit /Lang, /Title, /DisplayDocTitle, and XMP /Metadata
  pdfDoc.setProducer("Legacy Billing Export 2.1");
  pdfDoc.catalog.set(
    PDFName.of("MarkInfo"),
    pdfDoc.context.obj({ Marked: PDFBool.True }),
  );

  // Build /StructTreeRoot with intentional accessibility defects
  const structRootDict = pdfDoc.context.obj({
    Type: PDFName.of("StructTreeRoot"),
  });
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

  // Figure with NO /Alt attribute
  const figRef = makeStructElement(pdfDoc, {
    type: "Figure",
    pageRef: page.ref,
    parentRef: docRef,
    title: "Northwind Logistics Logo",
    bbox: [logoX, logoY, logoX + 130, logoY + 44],
  });
  const h1Ref = makeStructElement(pdfDoc, {
    type: "H1",
    pageRef: page.ref,
    parentRef: docRef,
    actualText: h1Text,
    bbox: [margin, height - 96, margin + 300, height - 64],
  });
  const metaPRef = makeStructElement(pdfDoc, {
    type: "P",
    pageRef: page.ref,
    parentRef: docRef,
    actualText: billMeta,
    bbox: [margin, height - 118, width - margin, height - 102],
  });
  // Decorative divider tagged as /Artifact (should NOT trigger missing alt)
  const artRef = makeStructElement(pdfDoc, {
    type: "Artifact",
    pageRef: page.ref,
    parentRef: docRef,
    title: "Decorative invoice divider",
    bbox: [margin, height - 138, width - margin, height - 130],
  });
  // Skipped heading H1 -> H3
  const h3Ref = makeStructElement(pdfDoc, {
    type: "H3",
    pageRef: page.ref,
    parentRef: docRef,
    actualText: h3Text,
    bbox: [margin, height - 180, margin + 220, height - 158],
  });

  // Table with only /TD (no /TH)
  const tblDict = pdfDoc.context.obj({
    Type: PDFName.of("StructElem"),
    S: PDFName.of("Table"),
    P: docRef,
    Pg: page.ref,
    A: pdfDoc.context.obj({
      O: PDFName.of("Layout"),
      BBox: pdfDoc.context.obj([
        PDFNumber.of(margin),
        PDFNumber.of(tableTop - rows.length * rowH),
        PDFNumber.of(margin + tblW),
        PDFNumber.of(tableTop),
      ]),
    }),
  });
  const tblRef = pdfDoc.context.register(tblDict);

  const trRefs = rows.map((row, rIdx) => {
    const ry = tableTop - (rIdx + 1) * rowH;
    const trDict = pdfDoc.context.obj({
      Type: PDFName.of("StructElem"),
      S: PDFName.of("TR"),
      P: tblRef,
      Pg: page.ref,
    });
    const trRef = pdfDoc.context.register(trDict);
    const cellRefs = row.map((cellText, cIdx) => {
      const nextX = cIdx < 3 ? colX[cIdx + 1] : margin + tblW;
      return makeStructElement(pdfDoc, {
        type: "TD", // Intentionally wrong for row 0!
        pageRef: page.ref,
        parentRef: trRef,
        actualText: cellText,
        bbox: [colX[cIdx], ry, nextX, ry + rowH],
      });
    });
    trDict.set(PDFName.of("K"), pdfDoc.context.obj(cellRefs));
    return trRef;
  });
  tblDict.set(PDFName.of("K"), pdfDoc.context.obj(trRefs));

  const totalPRef = makeStructElement(pdfDoc, {
    type: "P",
    pageRef: page.ref,
    parentRef: docRef,
    actualText: totalLine,
    bbox: [margin + 240, tableTop - rows.length * rowH - 36, width - margin, tableTop - rows.length * rowH - 18],
  });
  const notePRef = makeStructElement(pdfDoc, {
    type: "P",
    pageRef: page.ref,
    parentRef: docRef,
    actualText: lowContrastText,
    bbox: [margin, 114, width - margin, 132],
  });

  docDict.set(
    PDFName.of("K"),
    pdfDoc.context.obj([
      figRef,
      h1Ref,
      metaPRef,
      artRef,
      h3Ref,
      tblRef,
      totalPRef,
      notePRef,
    ]),
  );

  return pdfDoc.save({ useObjectStreams: false });
}

export const SAMPLE_PDFS: SamplePdfDescriptor[] = [
  {
    id: "compliant",
    fileName: "DEMO-compliant-eu-accessibility-brief.pdf",
    labelKey: "sampleCompliant",
    build: buildCompliantSamplePdf,
  },
  {
    id: "broken-invoice",
    fileName: "DEMO-broken-corporate-invoice.pdf",
    labelKey: "sampleBroken",
    build: buildBrokenInvoiceSamplePdf,
  },
];

export const DEMO_UBL_21_INVOICE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0</cbc:CustomizationID>
  <cbc:ID>DEMO-UBL-2026-1001</cbc:ID>
  <cbc:IssueDate>2026-12-15</cbc:IssueDate>
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  <cbc:Note>DEMO SAMPLE — Fictional UBL 2.1 Invoice for client-side preflight testing</cbc:Note>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>Nordic Timber &amp; Logistics AB (DEMO)</cbc:RegistrationName>
      </cac:PartyLegalEntity>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>SE556012345601</cbc:CompanyID>
      </cac:PartyTaxScheme>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>
    <cac:Party>
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>Bavaria Retail GmbH (DEMO)</cbc:RegistrationName>
      </cac:PartyLegalEntity>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>DE123456789</cbc:CompanyID>
      </cac:PartyTaxScheme>
    </cac:Party>
  </cac:AccountingCustomerParty>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="EUR">380.00</cbc:TaxAmount>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="EUR">2000.00</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="EUR">2000.00</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="EUR">2380.00</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="EUR">2380.00</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
</Invoice>`;

export const DEMO_CII_INVOICE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
  xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocument>
    <ram:ID>DEMO-CII-2026-2002</ram:ID>
    <ram:TypeCode>380</ram:TypeCode>
    <ram:IssueDateTime>
      <udt:DateTimeString format="102">20261218</udt:DateTimeString>
    </ram:IssueDateTime>
    <ram:IncludedNote>
      <ram:Content>DEMO SAMPLE — Fictional UN/CEFACT CII Invoice</ram:Content>
    </ram:IncludedNote>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:ApplicableHeaderTradeAgreement>
      <ram:SellerTradeParty>
        <ram:Name>Atelier Lumiere SARL (DEMO)</ram:Name>
        <ram:SpecifiedTaxRegistration>
          <ram:ID schemeID="VA">FR12345678901</ram:ID>
        </ram:SpecifiedTaxRegistration>
      </ram:SellerTradeParty>
      <ram:BuyerTradeParty>
        <ram:Name>Iberia Tech S.L. (DEMO)</ram:Name>
        <ram:SpecifiedTaxRegistration>
          <ram:ID schemeID="VA">ESB12345678</ram:ID>
        </ram:SpecifiedTaxRegistration>
      </ram:BuyerTradeParty>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:LineTotalAmount>1500.00</ram:LineTotalAmount>
        <ram:TaxBasisTotalAmount>1500.00</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="EUR">300.00</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>1800.00</ram:GrandTotalAmount>
        <ram:DuePayableAmount>1800.00</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;

export const DEMO_BROKEN_VAT_INVOICE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:ID>DEMO-ERR-2026-9001</cbc:ID>
  <cbc:IssueDate>invalid-date</cbc:IssueDate>
  <cbc:Note>DEMO SAMPLE — Intentionally broken invoice with VAT and field errors</cbc:Note>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>Contoso Freight AG (DEMO)</cbc:RegistrationName>
      </cac:PartyLegalEntity>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>DE998877665</cbc:CompanyID>
      </cac:PartyTaxScheme>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>
    <cac:Party>
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>Helvetia Imports GmbH (DEMO)</cbc:RegistrationName>
      </cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingCustomerParty>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="EUR">190.00</cbc:TaxAmount>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:TaxExclusiveAmount currencyID="EUR">1000.00</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="EUR">1250.00</cbc:TaxInclusiveAmount>
  </cac:LegalMonetaryTotal>
</Invoice>`;

async function buildHybridDemoInvoicePdf(opts: {
  title: string;
  heading: string;
  subtitle: string;
  xml: string;
  xmlFileName: string;
  compliant: boolean;
}): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const page = pdfDoc.addPage([595.28, 841.89]);
  page.node.set(PDFName.of("Tabs"), PDFName.of("S"));
  const { width, height } = page.getSize();
  const margin = 48;

  page.drawText(opts.heading, {
    x: margin,
    y: height - 72,
    size: 18,
    font: fontBold,
    color: rgb(0.06, 0.09, 0.16),
  });
  page.drawText(opts.subtitle, {
    x: margin,
    y: height - 100,
    size: 10.5,
    font: fontRegular,
    color: rgb(0.2, 0.25, 0.33),
  });

  await pdfDoc.attach(new TextEncoder().encode(opts.xml), opts.xmlFileName, {
    mimeType: "application/xml",
    description: `DEMO e-Invoice XML (${opts.xmlFileName})`,
  });

  pdfDoc.catalog.set(
    PDFName.of("MarkInfo"),
    pdfDoc.context.obj({ Marked: PDFBool.True }),
  );
  const structRootDict = pdfDoc.context.obj({ Type: PDFName.of("StructTreeRoot") });
  const structRootRef = pdfDoc.context.register(structRootDict);
  pdfDoc.catalog.set(PDFName.of("StructTreeRoot"), structRootRef);

  const docRef = pdfDoc.context.register(
    pdfDoc.context.obj({
      Type: PDFName.of("StructElem"),
      S: PDFName.of("Document"),
      P: structRootRef,
      Pg: page.ref,
    }),
  );
  structRootDict.set(PDFName.of("K"), docRef);

  const h1Ref = makeStructElement(pdfDoc, {
    type: "H1",
    pageRef: page.ref,
    parentRef: docRef,
    actualText: opts.heading,
    bbox: [margin, height - 86, width - margin, height - 56],
  });
  const pRef = makeStructElement(pdfDoc, {
    type: "P",
    pageRef: page.ref,
    parentRef: docRef,
    actualText: opts.subtitle,
    bbox: [margin, height - 114, width - margin, height - 88],
  });
  const docDict = pdfDoc.context.lookup(docRef, PDFDict);
  docDict.set(PDFName.of("K"), pdfDoc.context.obj([h1Ref, pRef]));

  if (opts.compliant) {
    pdfDoc.setTitle(opts.title, { showInWindowTitleBar: true });
    pdfDoc.catalog.set(PDFName.of("Lang"), PDFString.of("en-US"));
    pdfDoc.catalog.set(
      PDFName.of("ViewerPreferences"),
      pdfDoc.context.obj({ DisplayDocTitle: PDFBool.True }),
    );
    const xmp = buildXmpPacket({
      title: opts.title,
      lang: "en-US",
      pdfuaidPart: "1",
      producer: "PDF-UA X-Ray Demo Generator",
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
  }

  return pdfDoc.save({ useObjectStreams: false });
}

export async function buildValidUblInvoiceSamplePdf(): Promise<Uint8Array> {
  return buildHybridDemoInvoicePdf({
    title: "DEMO UBL 2.1 Invoice (DEMO-UBL-2026-1001)",
    heading: "DEMO — Valid UBL 2.1 Invoice #DEMO-UBL-2026-1001",
    subtitle:
      "DEMO SAMPLE: Nordic Timber & Logistics AB -> Bavaria Retail GmbH | Net EUR 2,000.00 + 19% VAT EUR 380.00 = EUR 2,380.00",
    xml: DEMO_UBL_21_INVOICE_XML,
    xmlFileName: "DEMO-ubl-2.1-invoice.xml",
    compliant: true,
  });
}

export async function buildValidCiiInvoiceSamplePdf(): Promise<Uint8Array> {
  return buildHybridDemoInvoicePdf({
    title: "DEMO CII Invoice (DEMO-CII-2026-2002)",
    heading: "DEMO — Valid UN/CEFACT CII Invoice #DEMO-CII-2026-2002",
    subtitle:
      "DEMO SAMPLE: Atelier Lumiere SARL -> Iberia Tech S.L. | Net EUR 1,500.00 + 20% VAT EUR 300.00 = EUR 1,800.00",
    xml: DEMO_CII_INVOICE_XML,
    xmlFileName: "DEMO-cii-invoice.xml",
    compliant: true,
  });
}

export async function buildBrokenVatInvoiceSamplePdf(): Promise<Uint8Array> {
  return buildHybridDemoInvoicePdf({
    title: "DEMO Broken VAT Invoice (DEMO-ERR-2026-9001)",
    heading: "DEMO — Broken Invoice #DEMO-ERR-2026-9001 (VAT & Field Errors)",
    subtitle:
      "DEMO SAMPLE: Intentional invalid date, missing buyer VAT ID, and VAT math mismatch (1000 + 190 != 1250).",
    xml: DEMO_BROKEN_VAT_INVOICE_XML,
    xmlFileName: "DEMO-broken-vat-invoice.xml",
    compliant: false,
  });
}

export interface DemoInvoiceSampleDescriptor {
  id: "ubl-2.1" | "cii" | "broken-vat";
  format: "UBL-2.1" | "CII";
  fileName: string;
  xmlFileName: string;
  xml: string;
  isDemo: true;
  build: () => Promise<Uint8Array>;
}

export const DEMO_INVOICE_SAMPLES: DemoInvoiceSampleDescriptor[] = [
  {
    id: "ubl-2.1",
    format: "UBL-2.1",
    fileName: "DEMO-valid-ubl-2.1-invoice.pdf",
    xmlFileName: "DEMO-ubl-2.1-invoice.xml",
    xml: DEMO_UBL_21_INVOICE_XML,
    isDemo: true,
    build: buildValidUblInvoiceSamplePdf,
  },
  {
    id: "cii",
    format: "CII",
    fileName: "DEMO-valid-cii-invoice.pdf",
    xmlFileName: "DEMO-cii-invoice.xml",
    xml: DEMO_CII_INVOICE_XML,
    isDemo: true,
    build: buildValidCiiInvoiceSamplePdf,
  },
  {
    id: "broken-vat",
    format: "UBL-2.1",
    fileName: "DEMO-broken-vat-invoice.pdf",
    xmlFileName: "DEMO-broken-vat-invoice.xml",
    xml: DEMO_BROKEN_VAT_INVOICE_XML,
    isDemo: true,
    build: buildBrokenVatInvoiceSamplePdf,
  },
];

