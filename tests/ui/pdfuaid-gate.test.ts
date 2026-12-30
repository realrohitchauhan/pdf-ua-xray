import { describe, expect, it } from "vitest";
import { auditPdfBytes } from "../../src/core/auditor";
import {
  buildBrokenInvoiceSamplePdf,
  buildCompliantSamplePdf,
} from "../../src/core/samples";
import {
  deriveQuickFixDefaults,
  hasFailingStructuralChecks,
  patchQuickFixDraft,
  resolveQuickFixFormValues,
} from "../../src/ui/inspectorState";

describe("Gate pdfuaid:part=1 when structural checks fail", () => {
  it("disables setPdfuaid by default and ignores draft overrides when structural checks fail", async () => {
    const brokenReport = await auditPdfBytes(
      await buildBrokenInvoiceSamplePdf(),
      "broken.pdf",
    );

    expect(hasFailingStructuralChecks(brokenReport)).toBe(true);

    const defaults = deriveQuickFixDefaults(brokenReport);
    expect(defaults.setPdfuaid).toBe(false);

    const draft = patchQuickFixDraft(null, brokenReport, {
      setPdfuaid: true,
    });
    const resolved = resolveQuickFixFormValues(brokenReport, draft);
    expect(resolved.setPdfuaid).toBe(false);
  });

  it("allows setPdfuaid when all structural checks pass", async () => {
    const compliantReport = await auditPdfBytes(
      await buildCompliantSamplePdf(),
      "compliant.pdf",
    );

    expect(hasFailingStructuralChecks(compliantReport)).toBe(false);
    expect(deriveQuickFixDefaults(compliantReport).setPdfuaid).toBe(true);
  });
});
