import {
  executePdfWorkerRequest,
  type PdfWorkerRequest,
  type PdfWorkerResponse,
} from "./workerProtocol";

interface WorkerGlobalLike {
  onmessage: ((event: MessageEvent<PdfWorkerRequest>) => void) | null;
  postMessage: (message: PdfWorkerResponse, transfer?: ArrayBuffer[]) => void;
}

const workerScope = self as unknown as WorkerGlobalLike;

workerScope.onmessage = (event: MessageEvent<PdfWorkerRequest>) => {
  void executePdfWorkerRequest(event.data).then(({ response, transfer }) => {
    workerScope.postMessage(response, transfer);
  });
};
