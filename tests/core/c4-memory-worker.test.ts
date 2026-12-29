import { describe, expect, it, vi } from "vitest";
import {
  HARD_GUARD_FILE_BYTES,
  LARGE_FILE_WARNING_BYTES,
  assessPdfMemory,
  cleanupPdfPage,
  createTransferableBufferCopy,
  destroyPdfLoadingTask,
  toStandaloneArrayBuffer,
} from "../../src/core/memory";
import {
  createPdfWorkerClient,
  type WorkerLike,
} from "../../src/core/pdfWorkerClient";
import { buildBrokenInvoiceSamplePdf } from "../../src/core/samples";
import {
  executePdfWorkerRequest,
  type PdfWorkerRequest,
  type PdfWorkerResponse,
} from "../../src/core/workerProtocol";

describe("C4 memory boundaries and cleanup helpers", () => {
  it("classifies normal, >50 MB warning, and >150 MB hard-guard tiers", () => {
    expect(assessPdfMemory(0)).toEqual({
      byteLength: 0,
      tier: "normal",
      exceedsWarning: false,
      requiresConfirmation: false,
      estimatedPeakBytes: 0,
    });
    expect(assessPdfMemory(-42).byteLength).toBe(0);
    expect(assessPdfMemory(Number.NaN).tier).toBe("normal");

    expect(assessPdfMemory(LARGE_FILE_WARNING_BYTES).tier).toBe("normal");

    const warn = assessPdfMemory(LARGE_FILE_WARNING_BYTES + 1);
    expect(warn.tier).toBe("warning");
    expect(warn.exceedsWarning).toBe(true);
    expect(warn.requiresConfirmation).toBe(false);

    expect(assessPdfMemory(HARD_GUARD_FILE_BYTES).tier).toBe("warning");

    const guard = assessPdfMemory(HARD_GUARD_FILE_BYTES + 1);
    expect(guard.tier).toBe("hard-guard");
    expect(guard.exceedsWarning).toBe(true);
    expect(guard.requiresConfirmation).toBe(true);
    expect(guard.estimatedPeakBytes).toBe((HARD_GUARD_FILE_BYTES + 1) * 3);
  });

  it("creates isolated transferable buffer copies and reuses tightly bounded buffers", () => {
    const backing = new Uint8Array([10, 20, 30, 40, 50]);
    const subView = backing.subarray(1, 4);

    const copiedBuf = createTransferableBufferCopy(subView);
    const copiedView = new Uint8Array(copiedBuf);
    expect(Array.from(copiedView)).toEqual([20, 30, 40]);
    expect(copiedBuf).not.toBe(backing.buffer);

    copiedView[0] = 99;
    expect(backing[1]).toBe(20);

    // Full-length standalone Uint8Array reuses its backing buffer without copying.
    const exact = new Uint8Array([1, 2, 3]);
    expect(toStandaloneArrayBuffer(exact)).toBe(exact.buffer);

    // Sub-array view copies to a tightly sized standalone ArrayBuffer.
    const sliced = toStandaloneArrayBuffer(subView);
    expect(sliced.byteLength).toBe(3);
    expect(sliced).not.toBe(backing.buffer);
  });

  it("cleans up PDF.js pages and loading tasks idempotently", async () => {
    const cleanupSpy = vi.fn();
    cleanupPdfPage({ cleanup: cleanupSpy });
    expect(cleanupSpy).toHaveBeenCalledTimes(1);
    expect(() => cleanupPdfPage(null)).not.toThrow();
    expect(() => cleanupPdfPage(undefined)).not.toThrow();
    expect(() =>
      cleanupPdfPage({
        cleanup: () => {
          throw new Error("already destroyed");
        },
      }),
    ).not.toThrow();

    const destroySpy = vi.fn().mockResolvedValue(undefined);
    await destroyPdfLoadingTask({ destroy: destroySpy });
    expect(destroySpy).toHaveBeenCalledTimes(1);
    await expect(destroyPdfLoadingTask(null)).resolves.toBeUndefined();
    await expect(
      destroyPdfLoadingTask({
        destroy: async () => {
          throw new Error("cancelled");
        },
      }),
    ).resolves.toBeUndefined();
  });
});

describe("C4 worker protocol execution", () => {
  it("runs audit and quick-fix roundtrip via executePdfWorkerRequest", async () => {
    const source = await buildBrokenInvoiceSamplePdf();
    const auditReq: PdfWorkerRequest = {
      id: 1,
      type: "audit",
      bytes: createTransferableBufferCopy(source),
      fileName: "broken.pdf",
    };

    const auditOut = await executePdfWorkerRequest(auditReq);
    expect(auditOut.response.type).toBe("audit-result");
    if (auditOut.response.type !== "audit-result") return;
    expect(auditOut.response.report.summary.fail).toBeGreaterThan(0);

    const fixOut = await executePdfWorkerRequest({
      id: 2,
      type: "quickFix",
      bytes: createTransferableBufferCopy(source),
      payload: {
        title: "Worker Patched Invoice",
        displayDocTitle: true,
        lang: "en-US",
        setPdfuaidPart1: true,
      },
    });
    expect(fixOut.response.type).toBe("quickFix-result");
    expect(fixOut.transfer).toHaveLength(1);
    if (fixOut.response.type !== "quickFix-result") return;
    expect(fixOut.transfer[0]).toBe(fixOut.response.bytes);

    const reAudit = await executePdfWorkerRequest({
      id: 3,
      type: "audit",
      bytes: fixOut.response.bytes,
      fileName: "broken-patched.pdf",
    });
    expect(reAudit.response.type).toBe("audit-result");
    if (reAudit.response.type !== "audit-result") return;
    expect(reAudit.response.report.metadata.title).toBe("Worker Patched Invoice");
    expect(reAudit.response.report.metadata.lang).toBe("en-US");
  });

  it("preserves C1 malformed PDF classification and quick-fix rejection in worker protocol", async () => {
    const garbage = new TextEncoder().encode("not a pdf");
    const auditOut = await executePdfWorkerRequest({
      id: 10,
      type: "audit",
      bytes: createTransferableBufferCopy(garbage),
      fileName: "bad.pdf",
    });
    expect(auditOut.response.type).toBe("audit-result");
    if (auditOut.response.type === "audit-result") {
      expect(auditOut.response.report.issues.some((i) => i.ruleId === "PDFUA-PARSE-001")).toBe(
        true,
      );
    }

    const fixOut = await executePdfWorkerRequest({
      id: 11,
      type: "quickFix",
      bytes: createTransferableBufferCopy(garbage),
      payload: { title: "Should Fail" },
    });
    expect(fixOut.response.type).toBe("error");
    if (fixOut.response.type === "error") {
      expect(fixOut.response.message).toContain("malformed");
    }
  });
});

describe("C4 PdfWorkerClient lifecycle and fallback", () => {
  it("falls back to main thread when Worker is unavailable or throws", async () => {
    const source = await buildBrokenInvoiceSamplePdf();
    const nullClient = createPdfWorkerClient(() => null);
    const report = await nullClient.audit(source, "fallback.pdf");
    expect(report.metadata.fileName).toBe("fallback.pdf");
    expect(nullClient.isWorkerActive()).toBe(false);

    const throwingClient = createPdfWorkerClient(() => {
      throw new Error("Worker blocked");
    });
    const patched = await throwingClient.quickFix(source, {
      title: "Fallback Title",
      lang: "en-US",
    });
    expect(patched.byteLength).toBeGreaterThan(0);
    expect(throwingClient.isWorkerActive()).toBe(false);
  });

  it("transfers copies cleanly, correlates responses by id, and rejects on terminate", async () => {
    const posted: Array<{ msg: PdfWorkerRequest; transfer: ArrayBuffer[] }> = [];
    let workerInstance: WorkerLike | null = null;
    const terminateSpy = vi.fn();

    const client = createPdfWorkerClient(() => {
      workerInstance = {
        onmessage: null,
        onerror: null,
        postMessage: (msg, transfer) => {
          posted.push({ msg, transfer });
        },
        terminate: terminateSpy,
      };
      return workerInstance;
    });

    const master = new Uint8Array([37, 80, 68, 70, 45]);
    const p1 = client.audit(master, "one.pdf");
    const p2 = client.quickFix(master, { title: "Two" });

    expect(posted).toHaveLength(2);
    expect(posted[0].transfer).toHaveLength(1);
    expect(posted[0].transfer[0]).not.toBe(master.buffer);
    expect(posted[1].transfer[0]).not.toBe(master.buffer);
    // Caller's master buffer remains intact and un-detached.
    expect(Array.from(master)).toEqual([37, 80, 68, 70, 45]);

    const fakeRes2: PdfWorkerResponse = {
      id: posted[1].msg.id,
      type: "quickFix-result",
      bytes: new Uint8Array([1, 2, 3, 4]).buffer,
    };
    workerInstance!.onmessage?.({ data: fakeRes2 } as MessageEvent<PdfWorkerResponse>);
    await expect(p2).resolves.toEqual(new Uint8Array([1, 2, 3, 4]));

    client.terminate();
    expect(terminateSpy).toHaveBeenCalledTimes(1);
    await expect(p1).rejects.toThrow("terminated");
  });
});
