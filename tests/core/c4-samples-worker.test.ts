import { describe, expect, it } from "vitest";
import { auditPdfBytes } from "../../src/core/auditor";
import { handleWorkerRequest } from "../../src/core/auditWorker";
import { validateInvoiceXml } from "../../src/core/invoiceXml";
import {
  HARD_GUARD_BYTES,
  SOFT_WARNING_BYTES,
  assertWithinRamGuard,
  evaluateFileSizeGuard,
} from "../../src/core/ramGuard";
import {
  DEMO_BROKEN_VAT_INVOICE_XML,
  DEMO_CII_INVOICE_XML,
  DEMO_INVOICE_SAMPLES,
  DEMO_UBL_21_INVOICE_XML,
  buildBrokenVatInvoiceSamplePdf,
  buildCompliantSamplePdf,
  buildValidCiiInvoiceSamplePdf,
  buildValidUblInvoiceSamplePdf,
} from "../../src/core/samples";
import { createAuditWorkerClient } from "../../src/core/workerClient";
import type { WorkerLike, WorkerRequest, WorkerResponse } from "../../src/core/workerProtocol";

describe("C4 DEMO Sample Invoices (UBL 2.1, CII & Broken VAT)", () => {
  it("validates the DEMO UBL 2.1 and DEMO CII invoices as valid and tags all samples as DEMO", async () => {
    expect(DEMO_INVOICE_SAMPLES).toHaveLength(3);
    for (const sample of DEMO_INVOICE_SAMPLES) {
      expect(sample.isDemo).toBe(true);
      expect(sample.fileName.startsWith("DEMO-")).toBe(true);
    }

    const ublResult = validateInvoiceXml(DEMO_UBL_21_INVOICE_XML);
    expect(ublResult.valid).toBe(true);
    expect(ublResult.format).toBe("UBL-2.1");
    expect(ublResult.isDemo).toBe(true);
    expect(ublResult.invoiceId).toBe("DEMO-UBL-2026-1001");
    expect(ublResult.errors).toHaveLength(0);

    const ciiResult = validateInvoiceXml(DEMO_CII_INVOICE_XML);
    expect(ciiResult.valid).toBe(true);
    expect(ciiResult.format).toBe("CII");
    expect(ciiResult.isDemo).toBe(true);
    expect(ciiResult.invoiceId).toBe("DEMO-CII-2026-2002");
    expect(ciiResult.errors).toHaveLength(0);

    const ublPdfReport = await auditPdfBytes(
      await buildValidUblInvoiceSamplePdf(),
      "DEMO-valid-ubl-2.1-invoice.pdf",
    );
    expect(ublPdfReport.summary.isCompliant).toBe(true);
    expect(ublPdfReport.summary.fail).toBe(0);

    const ciiPdfReport = await auditPdfBytes(
      await buildValidCiiInvoiceSamplePdf(),
      "DEMO-valid-cii-invoice.pdf",
    );
    expect(ciiPdfReport.summary.isCompliant).toBe(true);
    expect(ciiPdfReport.summary.fail).toBe(0);
  });

  it("flags VAT calculation and required field errors on the DEMO broken invoice", async () => {
    const brokenXmlResult = validateInvoiceXml(DEMO_BROKEN_VAT_INVOICE_XML);
    expect(brokenXmlResult.valid).toBe(false);
    expect(brokenXmlResult.format).toBe("UBL-2.1");
    expect(brokenXmlResult.isDemo).toBe(true);

    const errorCodes = new Set(brokenXmlResult.errors.map((e) => e.code));
    expect(errorCodes.has("INV-FIELD-002")).toBe(true);
    expect(errorCodes.has("INV-VAT-002")).toBe(true);
    expect(errorCodes.has("INV-VAT-004")).toBe(true);

    const brokenPdfReport = await auditPdfBytes(
      await buildBrokenVatInvoiceSamplePdf(),
      "DEMO-broken-vat-invoice.pdf",
    );
    expect(brokenPdfReport.summary.isCompliant).toBe(false);
    expect(brokenPdfReport.summary.fail).toBeGreaterThan(0);
  });
});

describe("C4 Browser RAM Boundaries (50 MB Warn & 150 MB Hard Guard)", () => {
  it("enforces soft warning at >50 MB and hard confirmation guard at >150 MB", () => {
    const small = evaluateFileSizeGuard(1024 * 1024);
    expect(small.status).toBe("ok");
    expect(small.allowProceed).toBe(true);
    expect(small.requiresConfirmation).toBe(false);

    const atSoftBoundary = evaluateFileSizeGuard(SOFT_WARNING_BYTES);
    expect(atSoftBoundary.status).toBe("ok");

    const softWarn = evaluateFileSizeGuard(SOFT_WARNING_BYTES + 1);
    expect(softWarn.status).toBe("warn");
    expect(softWarn.allowProceed).toBe(true);
    expect(softWarn.requiresConfirmation).toBe(false);

    const hardBlocked = evaluateFileSizeGuard(HARD_GUARD_BYTES + 1, false);
    expect(hardBlocked.status).toBe("confirm-required");
    expect(hardBlocked.allowProceed).toBe(false);
    expect(hardBlocked.requiresConfirmation).toBe(true);
    expect(() => assertWithinRamGuard(HARD_GUARD_BYTES + 1, false)).toThrow(
      /150 MB/,
    );

    const hardConfirmed = evaluateFileSizeGuard(HARD_GUARD_BYTES + 1, true);
    expect(hardConfirmed.status).toBe("warn");
    expect(hardConfirmed.allowProceed).toBe(true);
    expect(hardConfirmed.requiresConfirmation).toBe(false);
    expect(() => assertWithinRamGuard(HARD_GUARD_BYTES + 1, true)).not.toThrow();
  });
});

describe("C4 Web Worker Protocol & Main-Thread Fallback", () => {
  it("processes audit, quick-fix, and validate-xml requests through the worker transport without detaching caller buffers", async () => {
    let postedCount = 0;
    let terminated = false;

    const mockWorkerFactory = (): WorkerLike => {
      const worker: WorkerLike = {
        onmessage: null,
        onerror: null,
        postMessage(message: WorkerRequest) {
          postedCount++;
          void handleWorkerRequest(message).then((response: WorkerResponse) => {
            worker.onmessage?.({ data: response } as MessageEvent<WorkerResponse>);
          });
        },
        terminate() {
          terminated = true;
        },
      };
      return worker;
    };

    const client = createAuditWorkerClient(mockWorkerFactory);
    const pdfBytes = await buildCompliantSamplePdf();
    const originalLength = pdfBytes.byteLength;

    const report = await client.audit(
      pdfBytes,
      "DEMO-compliant-eu-accessibility-brief.pdf",
    );
    expect(report.summary.isCompliant).toBe(true);
    expect(pdfBytes.byteLength).toBe(originalLength); // Master buffer stayed intact

    const xmlRes = await client.validateXml(DEMO_UBL_21_INVOICE_XML);
    expect(xmlRes.valid).toBe(true);
    expect(xmlRes.format).toBe("UBL-2.1");

    const patched = await client.quickFix(pdfBytes, {
      title: "Worker Patched Title",
      displayDocTitle: true,
      lang: "en-US",
    });
    expect(patched.byteLength).toBeGreaterThan(0);

    expect(postedCount).toBe(3);
    expect(client.isUsingWorker()).toBe(true);

    client.dispose();
    expect(terminated).toBe(true);
  });

  it("falls back cleanly to main-thread execution when Worker instantiation fails", async () => {
    const throwingFactory = (): WorkerLike => {
      throw new Error("Web Workers unavailable in this environment");
    };

    const client = createAuditWorkerClient(throwingFactory);
    const pdfBytes = await buildCompliantSamplePdf();

    const report = await client.audit(
      pdfBytes,
      "DEMO-compliant-eu-accessibility-brief.pdf",
    );
    expect(report.summary.isCompliant).toBe(true);
    expect(client.isUsingWorker()).toBe(false);

    const xmlRes = await client.validateXml(DEMO_BROKEN_VAT_INVOICE_XML);
    expect(xmlRes.valid).toBe(false);
    expect(xmlRes.errors.length).toBeGreaterThan(0);
  });
});
