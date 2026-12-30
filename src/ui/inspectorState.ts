import type {
  AuditCategory,
  AuditReport,
  PdfMetadataSummary,
  ScreenReaderItem,
} from "@/core/types";

export interface QuickFixFormValues {
  docTitle: string;
  displayDocTitle: boolean;
  lang: string;
  setPdfuaid: boolean;
  altInputs: Record<string, string>;
}

export interface QuickFixDraft {
  sourceMetadata: PdfMetadataSummary;
  docTitle?: string;
  displayDocTitle?: boolean;
  lang?: string;
  setPdfuaid?: boolean;
  altInputs: Record<string, string>;
}

export type QuickFixDraftPatch = {
  docTitle?: string;
  displayDocTitle?: boolean;
  lang?: string;
  setPdfuaid?: boolean;
  altEntry?: [string, string];
};

export interface ScreenReaderPlaybackState {
  sourceFlow: ScreenReaderItem[];
  activeIdx: number | null;
  playing: boolean;
  syncedTagId: string | null;
}

export interface ScreenReaderDisplayState {
  activeIdx: number | null;
  playing: boolean;
}

const STRUCTURAL_CATEGORIES = new Set<AuditCategory>([
  "structure",
  "headings",
  "tables",
  "security",
]);

export function hasFailingStructuralChecks(
  report: AuditReport | null,
): boolean {
  if (!report) return false;
  return report.issues.some(
    (issue) =>
      issue.severity === "fail" &&
      (STRUCTURAL_CATEGORIES.has(issue.category) ||
        (!issue.fixable && issue.category !== "contrast")),
  );
}

export function deriveQuickFixDefaults(
  report: AuditReport | null,
): QuickFixFormValues {
  if (!report) {
    return {
      docTitle: "",
      displayDocTitle: true,
      lang: "en-US",
      setPdfuaid: true,
      altInputs: {},
    };
  }

  const altInputs: Record<string, string> = {};
  for (const fig of report.missingAltFigures) {
    altInputs[fig.tagNodeId] = fig.currentAlt || "";
  }

  return {
    docTitle:
      report.metadata.title ??
      report.metadata.fileName.replace(/\.pdf$/i, "").replace(/[-_]+/g, " "),
    displayDocTitle: report.metadata.displayDocTitle ?? true,
    lang: report.metadata.lang ?? "en-US",
    setPdfuaid: !hasFailingStructuralChecks(report),
    altInputs,
  };
}

export function resolveQuickFixFormValues(
  report: AuditReport | null,
  draft: QuickFixDraft | null,
): QuickFixFormValues {
  const defaults = deriveQuickFixDefaults(report);
  const activeDraft =
    report && draft?.sourceMetadata === report.metadata ? draft : null;

  if (!activeDraft) {
    return defaults;
  }

  const structuralBlocked = hasFailingStructuralChecks(report);

  return {
    docTitle: activeDraft.docTitle ?? defaults.docTitle,
    displayDocTitle: activeDraft.displayDocTitle ?? defaults.displayDocTitle,
    lang: activeDraft.lang ?? defaults.lang,
    setPdfuaid: structuralBlocked
      ? false
      : (activeDraft.setPdfuaid ?? defaults.setPdfuaid),
    altInputs: {
      ...defaults.altInputs,
      ...activeDraft.altInputs,
    },
  };
}

export function patchQuickFixDraft(
  prev: QuickFixDraft | null,
  report: AuditReport | null,
  patch: QuickFixDraftPatch,
): QuickFixDraft | null {
  if (!report) return prev;
  const base: QuickFixDraft =
    prev && prev.sourceMetadata === report.metadata
      ? prev
      : { sourceMetadata: report.metadata, altInputs: {} };

  const nextAltInputs = patch.altEntry
    ? { ...base.altInputs, [patch.altEntry[0]]: patch.altEntry[1] }
    : base.altInputs;

  return {
    ...base,
    ...(patch.docTitle !== undefined ? { docTitle: patch.docTitle } : {}),
    ...(patch.displayDocTitle !== undefined
      ? { displayDocTitle: patch.displayDocTitle }
      : {}),
    ...(patch.lang !== undefined ? { lang: patch.lang } : {}),
    ...(patch.setPdfuaid !== undefined ? { setPdfuaid: patch.setPdfuaid } : {}),
    altInputs: nextAltInputs,
  };
}

function clampIndex(idx: number, length: number): number {
  return Math.max(0, Math.min(idx, length - 1));
}

export function resolveScreenReaderDisplay(
  report: AuditReport | null,
  srState: ScreenReaderPlaybackState | null,
  selectedTagId: string | null,
): ScreenReaderDisplayState {
  const flow = report?.screenReaderFlow ?? [];
  if (flow.length === 0) {
    return { activeIdx: null, playing: false };
  }

  const activeSr =
    report && srState?.sourceFlow === flow ? srState : null;

  if (activeSr?.playing) {
    return {
      activeIdx: clampIndex(activeSr.activeIdx ?? 0, flow.length),
      playing: true,
    };
  }

  if (selectedTagId) {
    if (
      activeSr &&
      activeSr.syncedTagId === selectedTagId &&
      activeSr.activeIdx !== null
    ) {
      return {
        activeIdx: clampIndex(activeSr.activeIdx, flow.length),
        playing: false,
      };
    }

    const matchedIdx = flow.findIndex(
      (item) => item.tagNodeId === selectedTagId,
    );
    return {
      activeIdx: matchedIdx >= 0 ? matchedIdx : null,
      playing: false,
    };
  }

  if (
    activeSr &&
    activeSr.syncedTagId === null &&
    activeSr.activeIdx !== null
  ) {
    return {
      activeIdx: clampIndex(activeSr.activeIdx, flow.length),
      playing: false,
    };
  }

  return { activeIdx: null, playing: false };
}

export function startScreenReaderPlayback(
  flow: ScreenReaderItem[],
): {
  nextState: ScreenReaderPlaybackState;
  firstItem: ScreenReaderItem | null;
} {
  if (flow.length === 0) {
    return {
      nextState: {
        sourceFlow: flow,
        activeIdx: null,
        playing: false,
        syncedTagId: null,
      },
      firstItem: null,
    };
  }

  const firstItem = flow[0];
  return {
    nextState: {
      sourceFlow: flow,
      activeIdx: 0,
      playing: true,
      syncedTagId: firstItem.tagNodeId ?? null,
    },
    firstItem,
  };
}

export function stopScreenReaderPlayback(
  flow: ScreenReaderItem[],
  currentActiveIdx: number | null,
): ScreenReaderPlaybackState {
  if (flow.length === 0 || currentActiveIdx === null) {
    return {
      sourceFlow: flow,
      activeIdx: null,
      playing: false,
      syncedTagId: null,
    };
  }

  const clamped = clampIndex(currentActiveIdx, flow.length);
  return {
    sourceFlow: flow,
    activeIdx: clamped,
    playing: false,
    syncedTagId: flow[clamped]?.tagNodeId ?? null,
  };
}

export function selectScreenReaderIndex(
  flow: ScreenReaderItem[],
  idx: number,
): {
  nextState: ScreenReaderPlaybackState;
  item: ScreenReaderItem | null;
} {
  if (idx < 0 || idx >= flow.length) {
    return {
      nextState: {
        sourceFlow: flow,
        activeIdx: null,
        playing: false,
        syncedTagId: null,
      },
      item: null,
    };
  }

  const item = flow[idx];
  return {
    nextState: {
      sourceFlow: flow,
      activeIdx: idx,
      playing: false,
      syncedTagId: item.tagNodeId ?? null,
    },
    item,
  };
}

export function advanceScreenReaderPlayback(
  prev: ScreenReaderPlaybackState | null,
  flow: ScreenReaderItem[],
): {
  nextState: ScreenReaderPlaybackState;
  nextItem: ScreenReaderItem | null;
} {
  if (flow.length === 0) {
    return {
      nextState: {
        sourceFlow: flow,
        activeIdx: null,
        playing: false,
        syncedTagId: null,
      },
      nextItem: null,
    };
  }

  const currentIdx = prev && prev.sourceFlow === flow ? prev.activeIdx : null;
  const nextIdx = currentIdx === null ? 0 : currentIdx + 1;

  if (nextIdx >= flow.length) {
    const lastIdx = flow.length - 1;
    return {
      nextState: {
        sourceFlow: flow,
        activeIdx: lastIdx,
        playing: false,
        syncedTagId: flow[lastIdx]?.tagNodeId ?? null,
      },
      nextItem: null,
    };
  }

  const nextItem = flow[nextIdx];
  return {
    nextState: {
      sourceFlow: flow,
      activeIdx: nextIdx,
      playing: true,
      syncedTagId: nextItem.tagNodeId ?? null,
    },
    nextItem,
  };
}
