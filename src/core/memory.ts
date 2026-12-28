export const LARGE_FILE_WARNING_BYTES = 50 * 1024 * 1024; // 50 MB
export const HARD_GUARD_FILE_BYTES = 150 * 1024 * 1024; // 150 MB

export type FileMemoryTier = "normal" | "warning" | "hard-guard";

export interface FileMemoryAssessment {
  byteLength: number;
  tier: FileMemoryTier;
  exceedsWarning: boolean;
  requiresConfirmation: boolean;
  estimatedPeakBytes: number;
}

/**
 * Classifies a PDF's browser RAM footprint into normal, warning (>50 MB),
 * or hard-guard (>150 MB, requires explicit user confirmation before parse).
 */
export function assessPdfMemory(byteLength: number): FileMemoryAssessment {
  const safeBytes =
    typeof byteLength === "number" && Number.isFinite(byteLength) && byteLength > 0
      ? Math.floor(byteLength)
      : 0;

  const exceedsWarning = safeBytes > LARGE_FILE_WARNING_BYTES;
  const requiresConfirmation = safeBytes > HARD_GUARD_FILE_BYTES;
  const tier: FileMemoryTier = requiresConfirmation
    ? "hard-guard"
    : exceedsWarning
      ? "warning"
      : "normal";

  // Conservative estimate: source buffer + pdf-lib AST + PDF.js render copy.
  const estimatedPeakBytes = safeBytes * 3;

  return {
    byteLength: safeBytes,
    tier,
    exceedsWarning,
    requiresConfirmation,
    estimatedPeakBytes,
  };
}

/**
 * Creates a tightly sized standalone ArrayBuffer copy so Transferable
 * postMessage or PDF.js worker handoff never detaches the caller's master buffer.
 */
export function createTransferableBufferCopy(source: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(source.byteLength);
  copy.set(source);
  return copy.buffer;
}

/**
 * Converts a Uint8Array into a standalone ArrayBuffer suitable for transfer,
 * reusing the backing buffer directly when it is already tightly bounded.
 */
export function toStandaloneArrayBuffer(source: Uint8Array): ArrayBuffer {
  if (
    source.buffer instanceof ArrayBuffer &&
    source.byteOffset === 0 &&
    source.byteLength === source.buffer.byteLength
  ) {
    return source.buffer;
  }
  return createTransferableBufferCopy(source);
}

/**
 * Releases decoded fonts, images, and operator lists retained by a PDF.js page proxy.
 * Idempotent and safe against already-destroyed or mock pages.
 */
export function cleanupPdfPage(
  page: { cleanup?: () => void } | null | undefined,
): void {
  if (!page || typeof page.cleanup !== "function") return;
  try {
    page.cleanup();
  } catch {
    // Ignore errors when a page has already been destroyed during cancellation.
  }
}

/**
 * Destroys a PDF.js loading task deterministically so worker buffers are freed.
 * Idempotent and safe against already-destroyed or cancelled tasks.
 */
export async function destroyPdfLoadingTask(
  task: { destroy?: () => Promise<void> | void } | null | undefined,
): Promise<void> {
  if (!task || typeof task.destroy !== "function") return;
  try {
    await task.destroy();
  } catch {
    // Ignore cancellation / already-destroyed errors during unmount or file swap.
  }
}
