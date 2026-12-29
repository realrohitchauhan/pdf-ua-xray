import { auditPdfBytes } from "./auditor";
import { applyQuickFix } from "./fixer";
import { validateInvoiceXml } from "./invoiceXml";
import { assertWithinRamGuard } from "./ramGuard";
import type { WorkerRequest, WorkerResponse } from "./workerProtocol";

/**
 * Pure request dispatcher shared by the Vite Web Worker entrypoint and unit tests.
 */
export async function handleWorkerRequest(
  request: WorkerRequest,
): Promise<WorkerResponse> {
  try {
    switch (request.type) {
      case "audit": {
        assertWithinRamGuard(request.bytes.byteLength, request.confirmedLargeFile);
        const report = await auditPdfBytes(request.bytes, request.fileName);
        return {
          id: request.id,
          ok: true,
          type: "audit",
          report,
        };
      }
      case "quick-fix": {
        assertWithinRamGuard(request.bytes.byteLength, request.confirmedLargeFile);
        const bytes = await applyQuickFix(request.bytes, request.payload);
        return {
          id: request.id,
          ok: true,
          type: "quick-fix",
          bytes,
        };
      }
      case "validate-xml": {
        const result = validateInvoiceXml(request.xml);
        return {
          id: request.id,
          ok: true,
          type: "validate-xml",
          result,
        };
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      id: request.id,
      ok: false,
      type: request.type,
      error: message,
    };
  }
}

interface WorkerScopeLike {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (message: WorkerResponse, transfer?: Transferable[]) => void;
}

const isDedicatedWorker =
  typeof self !== "undefined" &&
  typeof (self as unknown as { document?: unknown }).document === "undefined" &&
  typeof (self as unknown as WorkerScopeLike).postMessage === "function";

if (isDedicatedWorker) {
  const scope = self as unknown as WorkerScopeLike;
  scope.onmessage = (event: MessageEvent<WorkerRequest>) => {
    void handleWorkerRequest(event.data).then((response) => {
      if (response.ok && response.type === "quick-fix") {
        scope.postMessage(response, [response.bytes.buffer]);
      } else {
        scope.postMessage(response);
      }
    });
  };
}
