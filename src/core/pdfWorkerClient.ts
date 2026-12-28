import { auditPdfBytes } from "./auditor";
import { applyQuickFix } from "./fixer";
import { createTransferableBufferCopy } from "./memory";
import type { AuditReport, QuickFixPayload } from "./types";
import type { PdfWorkerRequest, PdfWorkerResponse } from "./workerProtocol";

export interface WorkerLike {
  onmessage: ((event: MessageEvent<PdfWorkerResponse>) => void) | null;
  onerror: ((event: ErrorEvent | { message?: string }) => void) | null;
  postMessage: (message: PdfWorkerRequest, transfer: ArrayBuffer[]) => void;
  terminate: () => void;
}

export interface PdfWorkerClient {
  audit: (bytes: Uint8Array, fileName: string) => Promise<AuditReport>;
  quickFix: (bytes: Uint8Array, payload: QuickFixPayload) => Promise<Uint8Array>;
  terminate: () => void;
  isWorkerActive: () => boolean;
}

interface PendingEntry {
  resolve: (response: PdfWorkerResponse) => void;
  reject: (reason: Error) => void;
}

/**
 * Creates a request/response client backed by a lazy Web Worker with automatic
 * main-thread fallback when Web Workers are unavailable (e.g. Node or restricted iframes).
 */
export function createPdfWorkerClient(
  createWorker: () => WorkerLike | null,
): PdfWorkerClient {
  let worker: WorkerLike | null = null;
  let workerDisabled = false;
  let nextId = 1;
  const pending = new Map<number, PendingEntry>();

  const rejectAllPending = (reason: Error): void => {
    for (const entry of pending.values()) {
      entry.reject(reason);
    }
    pending.clear();
  };

  const terminate = (): void => {
    if (worker) {
      try {
        worker.terminate();
      } catch {
        // Ignore termination failures.
      }
      worker = null;
    }
    rejectAllPending(new Error("PDF worker was terminated."));
  };

  const ensureWorker = (): WorkerLike | null => {
    if (workerDisabled) return null;
    if (worker) return worker;

    try {
      const instance = createWorker();
      if (!instance) {
        workerDisabled = true;
        return null;
      }

      instance.onmessage = (event: MessageEvent<PdfWorkerResponse>) => {
        const msg = event.data;
        const entry = pending.get(msg.id);
        if (!entry) return;
        pending.delete(msg.id);
        entry.resolve(msg);
      };

      instance.onerror = (event: ErrorEvent | { message?: string }) => {
        const detail =
          typeof event.message === "string" && event.message.length > 0
            ? event.message
            : "PDF worker encountered a runtime error.";
        worker = null;
        workerDisabled = true;
        rejectAllPending(new Error(detail));
      };

      worker = instance;
      return worker;
    } catch {
      workerDisabled = true;
      return null;
    }
  };

  const send = (
    request: PdfWorkerRequest,
    transfer: ArrayBuffer[],
  ): Promise<PdfWorkerResponse> => {
    const activeWorker = ensureWorker();
    if (!activeWorker) {
      return Promise.reject(new Error("WORKER_UNAVAILABLE"));
    }

    return new Promise<PdfWorkerResponse>((resolve, reject) => {
      pending.set(request.id, { resolve, reject });
      try {
        activeWorker.postMessage(request, transfer);
      } catch (err) {
        pending.delete(request.id);
        const error = err instanceof Error ? err : new Error(String(err));
        reject(error);
      }
    });
  };

  const audit = async (
    bytes: Uint8Array,
    fileName: string,
  ): Promise<AuditReport> => {
    if (!ensureWorker()) {
      return auditPdfBytes(bytes, fileName);
    }

    const bufferCopy = createTransferableBufferCopy(bytes);
    const id = nextId++;
    let response: PdfWorkerResponse;
    try {
      response = await send({ id, type: "audit", bytes: bufferCopy, fileName }, [
        bufferCopy,
      ]);
    } catch (err) {
      if (err instanceof Error && err.message === "WORKER_UNAVAILABLE") {
        return auditPdfBytes(bytes, fileName);
      }
      throw err;
    }

    if (response.type === "error") {
      throw new Error(response.message);
    }
    if (response.type !== "audit-result") {
      throw new Error("Unexpected response from PDF audit worker.");
    }
    return response.report;
  };

  const quickFix = async (
    bytes: Uint8Array,
    payload: QuickFixPayload,
  ): Promise<Uint8Array> => {
    if (!ensureWorker()) {
      return applyQuickFix(bytes, payload);
    }

    const bufferCopy = createTransferableBufferCopy(bytes);
    const id = nextId++;
    let response: PdfWorkerResponse;
    try {
      response = await send({ id, type: "quickFix", bytes: bufferCopy, payload }, [
        bufferCopy,
      ]);
    } catch (err) {
      if (err instanceof Error && err.message === "WORKER_UNAVAILABLE") {
        return applyQuickFix(bytes, payload);
      }
      throw err;
    }

    if (response.type === "error") {
      throw new Error(response.message);
    }
    if (response.type !== "quickFix-result") {
      throw new Error("Unexpected response from PDF quick-fix worker.");
    }
    return new Uint8Array(response.bytes);
  };

  return {
    audit,
    quickFix,
    terminate,
    isWorkerActive: () => worker !== null,
  };
}

function createBrowserPdfWorker(): WorkerLike | null {
  if (typeof Worker === "undefined") return null;
  const instance = new Worker(new URL("./pdfWorker.ts", import.meta.url), {
    type: "module",
  });
  return instance as unknown as WorkerLike;
}

const defaultClient = createPdfWorkerClient(createBrowserPdfWorker);

export function auditPdfInWorker(
  bytes: Uint8Array,
  fileName: string,
): Promise<AuditReport> {
  return defaultClient.audit(bytes, fileName);
}

export function applyQuickFixInWorker(
  bytes: Uint8Array,
  payload: QuickFixPayload,
): Promise<Uint8Array> {
  return defaultClient.quickFix(bytes, payload);
}

export function terminatePdfWorker(): void {
  defaultClient.terminate();
}
