import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { auditPdfBytes, mergeContrastFindings } from "../../src/core/auditor";
import { formatReportHtml, formatReportJson } from "../../src/core/reports";

describe("Multi-page contrast coverage reporting", () => {
  it("tracks checked and unchecked pages and marks unchecked pages in JSON and HTML reports", async () => {
    const pdfDoc = await PDFDocument.create();
    pdfDoc.addPage([400, 400]).drawText("Page 1", { x: 40, y: 340, size: 12 });
    pdfDoc.addPage([400, 400]).drawText("Page 2", { x: 40, y: 340, size: 12 });
    pdfDoc.addPage([400, 400]).drawText("Page 3", { x: 40, y: 340, size: 12 });
    const bytes = await pdfDoc.save({ useObjectStreams: false });

    const initial = await auditPdfBytes(bytes, "three-pages.pdf");
    expect(initial.summary.contrastCheckedPages).toEqual([]);
    expect(initial.summary.contrastUncheckedPages).toEqual([1, 2, 3]);

    const afterPage1 = mergeContrastFindings(initial, 1, []);
    expect(afterPage1.summary.contrastCheckedPages).toEqual([1]);
    expect(afterPage1.summary.contrastUncheckedPages).toEqual([2, 3]);

    const uncheckedWarn = afterPage1.issues.find(
      (i) => i.id === "contrast-unchecked-pages",
    );
    expect(uncheckedWarn?.severity).toBe("warn");
    expect(uncheckedWarn?.whatFailed).toContain("2, 3");

    const htmlPartial = formatReportHtml(afterPage1);
    expect(htmlPartial).toContain("1 / 3 page(s)");
    expect(htmlPartial).toContain("2, 3");

    const jsonPartial = JSON.parse(formatReportJson(afterPage1));
    expect(jsonPartial.summary.contrastCheckedPages).toEqual([1]);
    expect(jsonPartial.summary.contrastUncheckedPages).toEqual([2, 3]);

    const afterPage2 = mergeContrastFindings(afterPage1, 2, []);
    const afterAll = mergeContrastFindings(afterPage2, 3, []);
    expect(afterAll.summary.contrastCheckedPages).toEqual([1, 2, 3]);
    expect(afterAll.summary.contrastUncheckedPages).toEqual([]);
    expect(
      afterAll.issues.some((i) => i.id === "contrast-unchecked-pages"),
    ).toBe(false);

    const htmlAll = formatReportHtml(afterAll);
    expect(htmlAll).toContain("3 / 3 page(s)");
  });
});
