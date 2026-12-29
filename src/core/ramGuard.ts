export const SOFT_WARNING_BYTES = 50 * 1024 * 1024; // 50 MB
export const HARD_GUARD_BYTES = 150 * 1024 * 1024; // 150 MB

export type RamGuardStatus = "ok" | "warn" | "confirm-required";

export interface FileSizeGuardResult {
  status: RamGuardStatus;
  byteLength: number;
  softWarningBytes: number;
  hardGuardBytes: number;
  requiresConfirmation: boolean;
  allowProceed: boolean;
  message?: string;
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Evaluates a file's byte length against browser RAM boundaries before allocating
 * full pdf-lib / pdfjs-dist structures or spawning worker buffers.
 */
export function evaluateFileSizeGuard(
  byteLength: number,
  confirmedLargeFile = false,
): FileSizeGuardResult {
  const safeBytes = Number.isFinite(byteLength) && byteLength > 0 ? byteLength : 0;

  if (safeBytes > HARD_GUARD_BYTES) {
    if (confirmedLargeFile) {
      return {
        status: "warn",
        byteLength: safeBytes,
        softWarningBytes: SOFT_WARNING_BYTES,
        hardGuardBytes: HARD_GUARD_BYTES,
        requiresConfirmation: false,
        allowProceed: true,
        message: `Large file confirmed (${formatMb(safeBytes)} > 150 MB). High browser memory usage expected.`,
      };
    }

    return {
      status: "confirm-required",
      byteLength: safeBytes,
      softWarningBytes: SOFT_WARNING_BYTES,
      hardGuardBytes: HARD_GUARD_BYTES,
      requiresConfirmation: true,
      allowProceed: false,
      message: `File size (${formatMb(safeBytes)}) exceeds the 150 MB browser RAM hard guard. Confirm before parsing to avoid tab out-of-memory crashes.`,
    };
  }

  if (safeBytes > SOFT_WARNING_BYTES) {
    return {
      status: "warn",
      byteLength: safeBytes,
      softWarningBytes: SOFT_WARNING_BYTES,
      hardGuardBytes: HARD_GUARD_BYTES,
      requiresConfirmation: false,
      allowProceed: true,
      message: `File size (${formatMb(safeBytes)}) exceeds 50 MB. Local parsing may take longer.`,
    };
  }

  return {
    status: "ok",
    byteLength: safeBytes,
    softWarningBytes: SOFT_WARNING_BYTES,
    hardGuardBytes: HARD_GUARD_BYTES,
    requiresConfirmation: false,
    allowProceed: true,
  };
}

/**
 * Throws an explicit guard error before allocating large parser buffers when
 * a >150 MB file has not been confirmed by the user.
 */
export function assertWithinRamGuard(
  byteLength: number,
  confirmedLargeFile = false,
): void {
  const check = evaluateFileSizeGuard(byteLength, confirmedLargeFile);
  if (!check.allowProceed) {
    throw new Error(
      check.message ??
        "File exceeds 150 MB browser RAM guard and requires explicit confirmation.",
    );
  }
}
