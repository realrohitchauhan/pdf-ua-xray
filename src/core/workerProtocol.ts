import type { InvoiceXmlValidationResult } from "./invoiceXml";
import type { AuditReport, QuickFixPayload } from "./types";

export type WorkerRequest =
  | {
      id: number;
      type: "audit";
      bytes: Uint8Array;
      fileName: string;
      confirmedLargeFile?: boolean;
    }
  | {
      id: number;
      type: "quick-fix";
      bytes: Uint8Array;
      payload: QuickFixPayload;
      confirmedLargeFile?: boolean;
    }
  | {
      id: number;
      type: "validate-xml";
      xml: string;
    };

export type WorkerResponse =
  | {
      id: number;
      ok: true;
      type: "audit";
      report: AuditReport;
    }
  | {
      id: number;
      ok: true;
      type: "quick-fix";
      bytes: Uint8Array;
    }
  | {
      id: number;
      ok: true;
      type: "validate-xml";
      result: InvoiceXmlValidationResult;
    }
  | {
      id: number;
      ok: false;
      type: WorkerRequest["type"];
      error: string;
    };

export interface WorkerLike {
  onmessage: ((event: MessageEvent<WorkerResponse>) => void) | null;
  onerror: ((event: ErrorEvent | Event) => void) | null;
  postMessage: (message: WorkerRequest, transfer?: Transferable[]) => void;
  terminate: () => void;
}
