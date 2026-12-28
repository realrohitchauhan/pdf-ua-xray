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
  const muted = rgb(0.2, 0.25, 0.33); // ~10.3:1 contrast on white (safe after canvas anti-aliasing)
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
