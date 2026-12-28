import { auditPdfBytes } from "./auditor";
import { applyQuickFix } from "./fixer";
import { toStandaloneArrayBuffer } from "./memory";
import type { AuditReport, QuickFixPayload } from "./types";

export type PdfWorkerRequest =
  | {
      id: number;
      type: "audit";
      bytes: ArrayBuffer;
      fileName: string;
    }
  | {
      id: number;
      type: "quickFix";
      bytes: ArrayBuffer;
      payload: QuickFixPayload;
    };

export type PdfWorkerResponse =
  | {
      id: number;
      type: "audit-result";
      report: AuditReport;
    }
  | {
      id: number;
      type: "quickFix-result";
      bytes: ArrayBuffer;
    }
  | {
      id: number;
      type: "error";
      message: string;
    };

export interface PdfWorkerExecutionResult {
  response: PdfWorkerResponse;
  transfer: ArrayBuffer[];
}

/**
 * Pure request handler shared by the Web Worker entrypoint and Node unit tests.
 * Keeps heavy PDF/UA parsing and pdf-lib patching off the main browser thread.
 */
export async function executePdfWorkerRequest(
  request: PdfWorkerRequest,
): Promise<PdfWorkerExecutionResult> {
  try {
    if (request.type === "audit") {
      const report = await auditPdfBytes(
        new Uint8Array(request.bytes),
        request.fileName,
      );
      return {
        response: { id: request.id, type: "audit-result", report },
        transfer: [],
      };
    }

    const patched = await applyQuickFix(
      new Uint8Array(request.bytes),
      request.payload,
    );
    const outBuffer = toStandaloneArrayBuffer(patched);
    return {
      response: { id: request.id, type: "quickFix-result", bytes: outBuffer },
      transfer: [outBuffer],
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      response: { id: request.id, type: "error", message },
      transfer: [],
    };
  }
}
