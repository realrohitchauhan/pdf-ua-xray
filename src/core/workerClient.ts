import { handleWorkerRequest } from "./auditWorker";
import type { InvoiceXmlValidationResult } from "./invoiceXml";
import { assertWithinRamGuard } from "./ramGuard";
import type { AuditReport, QuickFixPayload } from "./types";
import type {
  WorkerLike,
  WorkerRequest,
  WorkerResponse,
} from "./workerProtocol";

export interface WorkerExecutionOptions {
  confirmedLargeFile?: boolean;
}

export interface AuditWorkerClient {
  audit: (
    bytes: Uint8Array,
    fileName: string,
    options?: WorkerExecutionOptions,
  ) => Promise<AuditReport>;
  quickFix: (
    bytes: Uint8Array,
    payload: QuickFixPayload,
    options?: WorkerExecutionOptions,
  ) => Promise<Uint8Array>;
  validateXml: (xml: string) => Promise<InvoiceXmlValidationResult>;
  isUsingWorker: () => boolean;
  dispose: () => void;
}

function createBundledViteWorker(): WorkerLike {
  return new Worker(new URL("./auditWorker.ts", import.meta.url), {
    type: "module",
  }) as unknown as WorkerLike;
}

/**
 * Creates a Web Worker client for heavy PDF/XML operations with clean
 * main-thread fallback when Web Workers are unavailable or fail to spawn.
 */
export function createAuditWorkerClient(
  workerFactory: () => WorkerLike = createBundledViteWorker,
): AuditWorkerClient {
  let worker: WorkerLike | null = null;
  let workerDisabled = typeof Worker === "undefined" && workerFactory === createBundledViteWorker;
  let nextId = 1;

  const pending = new Map<
    number,
    {
      resolve: (res: WorkerResponse) => void;
      reject: (err: Error) => void;
    }
  >();

  const rejectAllPending = (reason: string) => {
    for (const [id, entry] of pending.entries()) {
      pending.delete(id);
      entry.reject(new Error(reason));
    }
  };

  const ensureWorker = (): WorkerLike | null => {
    if (workerDisabled) return null;
    if (worker) return worker;

    try {
      const instance = workerFactory();
      instance.onmessage = (event: MessageEvent<WorkerResponse>) => {
        const msg = event.data;
        const entry = pending.get(msg.id);
        if (!entry) return;
        pending.delete(msg.id);
        entry.resolve(msg);
      };
      instance.onerror = () => {
        workerDisabled = true;
        worker = null;
        rejectAllPending("Audit Web Worker encountered a runtime error.");
      };
      worker = instance;
      return worker;
    } catch {
      workerDisabled = true;
      worker = null;
      return null;
    }
  };

  const send = async (request: WorkerRequest): Promise<WorkerResponse> => {
    const activeWorker = ensureWorker();
    if (!activeWorker) {
      return handleWorkerRequest(request);
    }

    try {
      return await new Promise<WorkerResponse>((resolve, reject) => {
        pending.set(request.id, { resolve, reject });
        // Pass a transferable slice for binary payloads so the caller's master
        // Uint8Array is never detached on the main thread.
        if (request.type === "audit" || request.type === "quick-fix") {
          const copy = request.bytes.slice();
          const msg: WorkerRequest = { ...request, bytes: copy };
          activeWorker.postMessage(msg, [copy.buffer]);
        } else {
          activeWorker.postMessage(request);
        }
      });
    } catch {
      // Fallback cleanly to main thread if worker posting or execution fails.
      workerDisabled = true;
      worker?.terminate();
      worker = null;
      return handleWorkerRequest(request);
    }
  };

  return {
    async audit(bytes, fileName, options) {
      assertWithinRamGuard(bytes.byteLength, options?.confirmedLargeFile);
      const res = await send({
        id: nextId++,
        type: "audit",
        bytes,
        fileName,
        confirmedLargeFile: options?.confirmedLargeFile,
      });
      if (!res.ok) throw new Error(res.error);
      if (res.type !== "audit") throw new Error("Unexpected worker response type.");
      return res.report;
    },

    async quickFix(bytes, payload, options) {
      assertWithinRamGuard(bytes.byteLength, options?.confirmedLargeFile);
      const res = await send({
        id: nextId++,
        type: "quick-fix",
        bytes,
        payload,
        confirmedLargeFile: options?.confirmedLargeFile,
      });
      if (!res.ok) throw new Error(res.error);
      if (res.type !== "quick-fix") throw new Error("Unexpected worker response type.");
      return res.bytes;
    },

    async validateXml(xml) {
      const res = await send({
        id: nextId++,
        type: "validate-xml",
        xml,
      });
      if (!res.ok) throw new Error(res.error);
      if (res.type !== "validate-xml") {
        throw new Error("Unexpected worker response type.");
      }
      return res.result;
    },

    isUsingWorker() {
      return !workerDisabled && worker !== null;
    },

    dispose() {
      rejectAllPending("Audit Web Worker disposed.");
      if (worker) {
        worker.terminate();
        worker = null;
      }
    },
  };
}

let sharedClient: AuditWorkerClient | null = null;

function getSharedClient(): AuditWorkerClient {
  if (!sharedClient) {
    sharedClient = createAuditWorkerClient();
  }
  return sharedClient;
}

export async function runAuditInWorker(
  bytes: Uint8Array,
  fileName: string,
  options?: WorkerExecutionOptions,
): Promise<AuditReport> {
  return getSharedClient().audit(bytes, fileName, options);
}

export async function runQuickFixInWorker(
  bytes: Uint8Array,
  payload: QuickFixPayload,
  options?: WorkerExecutionOptions,
): Promise<Uint8Array> {
  return getSharedClient().quickFix(bytes, payload, options);
}

export async function runXmlValidationInWorker(
  xml: string,
): Promise<InvoiceXmlValidationResult> {
  return getSharedClient().validateXml(xml);
}

export function disposeAuditWorker(): void {
  if (sharedClient) {
    sharedClient.dispose();
    sharedClient = null;
  }
}
