import { describe, expect, it } from "vitest";
import { auditPdfBytes } from "../../src/core/auditor";
import { evaluateWcagContrast, hexToRgb } from "../../src/core/contrast";
import { applyQuickFix } from "../../src/core/fixer";
import { formatReportHtml, formatReportJson } from "../../src/core/reports";
import {
  buildBrokenInvoiceSamplePdf,
  buildCompliantSamplePdf,
} from "../../src/core/samples";

const MESSAGE_FORMAT = /^\[[A-Z0-9-]+\] — .+\. Expected: .+\. Fix: .+\.$/;

describe("PDF-UA X-Ray Audit Engine", () => {
  it("passes the compliant tagged PDF/UA-1 DEMO sample with zero failures", async () => {
    const bytes = await buildCompliantSamplePdf();
    const report = await auditPdfBytes(
      bytes,
      "DEMO-compliant-eu-accessibility-brief.pdf",
    );

    expect(report.metadata.isTagged).toBe(true);
    expect(report.metadata.lang).toBe("en-US");
    expect(report.metadata.displayDocTitle).toBe(true);
    expect(report.metadata.pdfuaidPart).toBe("1");
    expect(report.summary.fail).toBe(0);
    expect(report.summary.isCompliant).toBe(true);
    expect(report.summary.figuresTotal).toBe(1);
    expect(report.summary.figuresMissingAlt).toBe(0);
    expect(report.summary.tablesTotal).toBe(1);
    expect(report.summary.artifactsCount).toBe(1);
    expect(report.flatReadingOrder.length).toBeGreaterThan(5);

    for (const issue of report.issues) {
      expect(issue.message).toMatch(MESSAGE_FORMAT);
    }

    // Artifacts must never appear in the screen-reader flow.
    expect(
      report.screenReaderFlow.some((item) =>
        item.text.toLowerCase().includes("decorative horizontal divider"),
      ),
    ).toBe(false);
  });

  it("detects all intentional failures on the broken corporate invoice DEMO sample", async () => {
    const bytes = await buildBrokenInvoiceSamplePdf();
    const report = await auditPdfBytes(
      bytes,
      "DEMO-broken-corporate-invoice.pdf",
    );

    expect(report.summary.isCompliant).toBe(false);
    expect(report.metadata.lang).toBeNull();
    expect(report.metadata.displayDocTitle).toBeNull();
    expect(report.metadata.pdfuaidPart).toBeNull();

    const failedRuleIds = new Set(
      report.issues.filter((i) => i.severity === "fail").map((i) => i.ruleId),
    );
    expect(failedRuleIds.has("PDFUA-LANG-001")).toBe(true);
    expect(failedRuleIds.has("PDFUA-TITLE-001")).toBe(true);
    expect(failedRuleIds.has("PDFUA-XMP-001")).toBe(true);
    expect(failedRuleIds.has("PDFUA-HEAD-001")).toBe(true);
    expect(failedRuleIds.has("PDFUA-ALT-001")).toBe(true);
    expect(failedRuleIds.has("PDFUA-TBL-002")).toBe(true);

    // Exactly 1 /Figure missing /Alt (the /Artifact divider must NOT be flagged).
    expect(report.summary.figuresTotal).toBe(1);
    expect(report.summary.figuresMissingAlt).toBe(1);
    expect(report.summary.artifactsCount).toBe(1);
    expect(report.missingAltFigures).toHaveLength(1);

    // Verify exact rule message format on every issue.
    for (const issue of report.issues) {
      expect(issue.message).toMatch(MESSAGE_FORMAT);
    }

    // Screen reader must announce missing alt text and missing headers.
    const srText = report.screenReaderFlow.map((s) => s.text).join("\n");
    expect(srText).toContain("MISSING ALT TEXT");
    expect(srText).toContain("NO HEADER CELLS /TH");
  });

  it("patches DisplayDocTitle, /Lang, XMP pdfuaid:part=1, and Figure /Alt via quick-fix", async () => {
    const brokenBytes = await buildBrokenInvoiceSamplePdf();
    const before = await auditPdfBytes(
      brokenBytes,
      "DEMO-broken-corporate-invoice.pdf",
    );

    const missingFig = before.missingAltFigures[0];
    expect(missingFig).toBeDefined();

    const altTexts: Record<string, string> = {
      [missingFig.tagNodeId]: "Northwind Logistics GmbH corporate logo",
    };
    if (missingFig.objectNumber !== undefined) {
      altTexts[`obj:${missingFig.objectNumber}`] =
        "Northwind Logistics GmbH corporate logo";
    }

    const patchedBytes = await applyQuickFix(brokenBytes, {
      title: "Northwind Invoice INV-2026-0419",
      displayDocTitle: true,
      lang: "de-DE",
      setPdfuaidPart1: true,
      altTexts,
    });

    const after = await auditPdfBytes(
      patchedBytes,
      "DEMO-broken-corporate-invoice-patched.pdf",
    );

    expect(after.metadata.title).toBe("Northwind Invoice INV-2026-0419");
    expect(after.metadata.displayDocTitle).toBe(true);
    expect(after.metadata.lang).toBe("de-DE");
    // Sample still has other failures, so no PDF/UA claim is written.
    expect(after.metadata.pdfuaidPart).toBeNull();
    expect(after.summary.figuresMissingAlt).toBe(0);

    const remainingFails = new Set(
      after.issues.filter((i) => i.severity === "fail").map((i) => i.ruleId),
    );
    expect(remainingFails.has("PDFUA-LANG-001")).toBe(false);
    expect(remainingFails.has("PDFUA-TITLE-001")).toBe(false);
    expect(remainingFails.has("PDFUA-XMP-001")).toBe(true);
    expect(remainingFails.has("PDFUA-ALT-001")).toBe(false);

    // Structural issues that require source re-export still remain accurately reported.
    expect(remainingFails.has("PDFUA-HEAD-001")).toBe(true);
    expect(remainingFails.has("PDFUA-TBL-002")).toBe(true);
  });

  it("exports valid JSON and self-contained HTML reports", async () => {
    const bytes = await buildBrokenInvoiceSamplePdf();
    const report = await auditPdfBytes(
      bytes,
      "DEMO-broken-corporate-invoice.pdf",
    );

    const jsonStr = formatReportJson(report);
    const parsed = JSON.parse(jsonStr);
    expect(parsed.metadata.fileName).toBe("DEMO-broken-corporate-invoice.pdf");
    expect(Array.isArray(parsed.issues)).toBe(true);

    const htmlStr = formatReportHtml(report);
    expect(htmlStr).toContain("<!doctype html>");
    expect(htmlStr).toContain("PDF-UA X-Ray — Accessibility Preflight Report");
    expect(htmlStr).toContain("PDFUA-ALT-001");
    expect(htmlStr).not.toContain("https://cdn.");
  });

  it("evaluates WCAG 2.2 AA contrast thresholds accurately", () => {
    const white = hexToRgb("#FFFFFF");
    const darkInk = hexToRgb("#0F172A");
    const lightGray = hexToRgb("#9CA3AF");
    const midGray = hexToRgb("#767676");

    // Dark slate on white clearly passes 4.5:1
    const good = evaluateWcagContrast(darkInk, white, 10, false);
    expect(good.passes).toBe(true);
    expect(good.ratio).toBeGreaterThan(15);

    // #9CA3AF on white fails normal text (4.5:1)
    const bad = evaluateWcagContrast(lightGray, white, 9, false);
    expect(bad.passes).toBe(false);
    expect(bad.required).toBe(4.5);

    // #767676 on white (~4.54:1) passes large text (3.0:1) and normal text
    const largeOk = evaluateWcagContrast(midGray, white, 18, false);
    expect(largeOk.isLargeText).toBe(true);
    expect(largeOk.required).toBe(3.0);
    expect(largeOk.passes).toBe(true);
  });
});
