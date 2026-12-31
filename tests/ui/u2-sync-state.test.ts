import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { auditPdfBytes, mergeContrastFindings } from "../../src/core/auditor";
import { applyQuickFix } from "../../src/core/fixer";
import { UI_STRINGS } from "../../src/core/i18n";
import {
  buildBrokenInvoiceSamplePdf,
  buildCompliantSamplePdf,
} from "../../src/core/samples";
import type { AuditIssue, AuditReport, TagNode } from "../../src/core/types";
import { InspectorPanel } from "../../src/ui/InspectorPanel";
import {
  advanceScreenReaderPlayback,
  deriveQuickFixDefaults,
  patchQuickFixDraft,
  resolveQuickFixFormValues,
  resolveScreenReaderDisplay,
  selectScreenReaderIndex,
  startScreenReaderPlayback,
  stopScreenReaderPlayback,
} from "../../src/ui/inspectorState";
import {
  buildSelectionForFigureFocus,
  buildSelectionForIssue,
  buildSelectionForScreenReaderItem,
  buildSelectionForTag,
  computeEffectiveCollapsedIds,
  findTagAncestorIds,
  findTagNodeById,
  resolveCanvasScrollTargetKey,
  scrollElementIntoViewSafely,
  toggleTreeNodeCollapsed,
} from "../../src/ui/paneSync";
import { TagTreePanel } from "../../src/ui/TagTreePanel";

function makeSampleTagTree(): TagNode[] {
  const thNode: TagNode = {
    id: "tag-th-1",
    type: "TH",
    readingOrder: 2,
    actualText: "Amount",
    page: 2,
    isArtifact: false,
    bbox: { page: 2, x: 0.1, y: 0.2, w: 0.3, h: 0.05 },
    status: "fail",
    issueIds: ["issue-tbl-scope"],
    children: [],
  };

  const trNode: TagNode = {
    id: "tag-tr-1",
    type: "TR",
    readingOrder: null,
    page: 2,
    isArtifact: false,
    status: "pass",
    issueIds: [],
    children: [thNode],
  };

  const tableNode: TagNode = {
    id: "tag-table-1",
    type: "Table",
    readingOrder: null,
    page: 2,
    isArtifact: false,
    status: "fail",
    issueIds: [],
    children: [trNode],
  };

  const h1Node: TagNode = {
    id: "tag-h1",
    type: "H1",
    readingOrder: 1,
    actualText: "Invoice Title",
    page: 1,
    isArtifact: false,
    bbox: { page: 1, x: 0.1, y: 0.1, w: 0.4, h: 0.06 },
    status: "pass",
    issueIds: [],
    children: [],
  };

  return [
    {
      id: "tag-doc",
      type: "Document",
      readingOrder: null,
      page: 1,
      isArtifact: false,
      status: "pass",
      issueIds: [],
      children: [h1Node, tableNode],
    },
  ];
}

describe("U2 InspectorPanel derived Quick-Fix & Screen-Reader state", () => {
  it("derives defaults from report, preserves user draft across contrast merges, and resets on new audit", async () => {
    expect(deriveQuickFixDefaults(null)).toEqual({
      docTitle: "",
      displayDocTitle: true,
      lang: "en-US",
      setPdfuaid: true,
      altInputs: {},
    });

    const brokenBytes = await buildBrokenInvoiceSamplePdf();
    const brokenReport = await auditPdfBytes(
      brokenBytes,
      "DEMO-broken_corporate_invoice.pdf",
    );

    const initial = resolveQuickFixFormValues(brokenReport, null);
    expect(initial.docTitle).toBe("DEMO broken corporate invoice");
    expect(initial.lang).toBe("en-US");
    expect(initial.displayDocTitle).toBe(true);
    expect(Object.keys(initial.altInputs)).toHaveLength(1);

    const figId = brokenReport.missingAltFigures[0].tagNodeId;
    let draft = patchQuickFixDraft(null, brokenReport, {
      docTitle: "Edited Invoice Title",
    });
    draft = patchQuickFixDraft(draft, brokenReport, {
      lang: "de-DE",
      altEntry: [figId, "Northwind Logo"],
    });

    // Simulate async canvas contrast sampling merging into the same report.
    const contrastReport = mergeContrastFindings(brokenReport, 1, []);
    const afterContrast = resolveQuickFixFormValues(contrastReport, draft);
    expect(afterContrast.docTitle).toBe("Edited Invoice Title");
    expect(afterContrast.lang).toBe("de-DE");
    expect(afterContrast.altInputs[figId]).toBe("Northwind Logo");

    // Simulate Quick-Fix re-audit or loading another document -> new metadata object resets draft immediately.
    const patchedBytes = await applyQuickFix(brokenBytes, {
      title: "Patched Corporate Invoice",
      displayDocTitle: true,
      lang: "fr-FR",
      setPdfuaidPart1: true,
      altTexts: { [figId]: "Northwind Logo" },
    });
    const patchedReport = await auditPdfBytes(
      patchedBytes,
      "DEMO-broken-corporate-invoice-patched.pdf",
    );
    const afterReaudit = resolveQuickFixFormValues(patchedReport, draft);
    expect(afterReaudit.docTitle).toBe("Patched Corporate Invoice");
    expect(afterReaudit.lang).toBe("fr-FR");
    expect(afterReaudit.altInputs).toEqual({});
  });

  it("manages screen-reader step-through without empty-flow loops and syncs with selectedTagId", async () => {
    const brokenReport = await auditPdfBytes(
      await buildBrokenInvoiceSamplePdf(),
      "broken.pdf",
    );
    const compliantReport = await auditPdfBytes(
      await buildCompliantSamplePdf(),
      "compliant.pdf",
    );

    const emptyReport: AuditReport = {
      ...brokenReport,
      screenReaderFlow: [],
    };
    expect(resolveScreenReaderDisplay(emptyReport, null, null)).toEqual({
      activeIdx: null,
      playing: false,
    });

    // Start playback at item 0, step through, and stop cleanly at the end.
    const started = startScreenReaderPlayback(brokenReport.screenReaderFlow);
    expect(started.nextState.playing).toBe(true);
    expect(started.nextState.activeIdx).toBe(0);
    expect(started.firstItem?.index).toBe(1);

    let state = started.nextState;
    const visitedIndices: number[] = [];
    for (let i = 0; i < brokenReport.screenReaderFlow.length + 2; i++) {
      const step = advanceScreenReaderPlayback(
        state,
        brokenReport.screenReaderFlow,
      );
      state = step.nextState;
      if (step.nextItem) {
        visitedIndices.push(step.nextItem.index);
      }
      if (!state.playing) break;
    }
    expect(state.playing).toBe(false);
    expect(state.activeIdx).toBe(brokenReport.screenReaderFlow.length - 1);
    expect(visitedIndices.length).toBe(
      brokenReport.screenReaderFlow.length - 1,
    );

    // Stop mid-stream keeps activeIdx.
    const stopped = stopScreenReaderPlayback(brokenReport.screenReaderFlow, 2);
    expect(stopped.playing).toBe(false);
    expect(stopped.activeIdx).toBe(2);

    // Clicking [document] item (no tagNodeId) preserves index 0 when selectedTagId is null.
    const docClick = selectScreenReaderIndex(brokenReport.screenReaderFlow, 0);
    expect(
      resolveScreenReaderDisplay(brokenReport, docClick.nextState, null),
    ).toEqual({ activeIdx: 0, playing: false });

    // Selecting a tag in TagTreePanel or Canvas immediately syncs Screen Reader highlight.
    const taggedItemIdx = brokenReport.screenReaderFlow.findIndex((item) =>
      Boolean(item.tagNodeId),
    );
    expect(taggedItemIdx).toBeGreaterThan(0);
    const taggedNodeId =
      brokenReport.screenReaderFlow[taggedItemIdx].tagNodeId!;
    expect(
      resolveScreenReaderDisplay(brokenReport, docClick.nextState, taggedNodeId),
    ).toEqual({ activeIdx: taggedItemIdx, playing: false });

    // Switching to another document immediately clears stale playback state.
    expect(
      resolveScreenReaderDisplay(compliantReport, started.nextState, null),
    ).toEqual({ activeIdx: null, playing: false });

    // Contrast merge preserves playback state on the same document.
    const merged = mergeContrastFindings(brokenReport, 1, []);
    expect(
      resolveScreenReaderDisplay(merged, started.nextState, null),
    ).toEqual({ activeIdx: 0, playing: true });
  });
});

describe("U2 3-pane selection sync, tree expansion, and safe scrollIntoView", () => {
  it("finds nested tag ancestors and auto-expands collapsed parents for external selections", () => {
    const tree = makeSampleTagTree();
    expect(findTagAncestorIds(tree, "tag-th-1")).toEqual([
      "tag-doc",
      "tag-table-1",
      "tag-tr-1",
    ]);
    expect(findTagAncestorIds(tree, "missing")).toEqual([]);
    expect(findTagNodeById(tree, "tag-th-1")?.type).toBe("TH");

    // User manually collapses Document and Table.
    let collapseState = toggleTreeNodeCollapsed(null, tree, null, "tag-table-1");
    collapseState = toggleTreeNodeCollapsed(
      collapseState,
      tree,
      null,
      "tag-tr-1",
    );
    expect(
      Array.from(computeEffectiveCollapsedIds(collapseState, tree, null)),
    ).toEqual(["tag-table-1", "tag-tr-1"]);

    // Selecting tag-th-1 from Inspector or Canvas auto-expands its ancestor chain.
    const expandedForTh = computeEffectiveCollapsedIds(
      collapseState,
      tree,
      "tag-th-1",
    );
    expect(expandedForTh.has("tag-table-1")).toBe(false);
    expect(expandedForTh.has("tag-tr-1")).toBe(false);

    // User can still manually re-collapse Table while tag-th-1 remains selected.
    const manualRecollapse = toggleTreeNodeCollapsed(
      collapseState,
      tree,
      "tag-th-1",
      "tag-table-1",
    );
    expect(
      computeEffectiveCollapsedIds(manualRecollapse, tree, "tag-th-1").has(
        "tag-table-1",
      ),
    ).toBe(true);

    // Loading a new tree reference resets collapsed nodes.
    const freshTree = makeSampleTagTree();
    expect(
      computeEffectiveCollapsedIds(manualRecollapse, freshTree, null).size,
    ).toBe(0);
  });

  it("scrolls safely with nearest block/inline alignment and handles legacy fallbacks", () => {
    expect(scrollElementIntoViewSafely(null)).toBe(false);
    expect(scrollElementIntoViewSafely(undefined)).toBe(false);

    const smoothSpy = vi.fn();
    expect(
      scrollElementIntoViewSafely(
        { scrollIntoView: smoothSpy },
        { prefersReducedMotion: false },
      ),
    ).toBe(true);
    expect(smoothSpy).toHaveBeenCalledWith({
      behavior: "smooth",
      block: "nearest",
      inline: "nearest",
    });

    const reducedSpy = vi.fn();
    expect(
      scrollElementIntoViewSafely(
        { scrollIntoView: reducedSpy },
        { prefersReducedMotion: true },
      ),
    ).toBe(true);
    expect(reducedSpy).toHaveBeenCalledWith({
      behavior: "auto",
      block: "nearest",
      inline: "nearest",
    });

    const fallbackSpy = vi.fn((arg?: boolean | ScrollIntoViewOptions) => {
      if (typeof arg === "object") {
        throw new Error("options unsupported");
      }
    });
    expect(
      scrollElementIntoViewSafely({ scrollIntoView: fallbackSpy }),
    ).toBe(true);
    expect(fallbackSpy).toHaveBeenCalledTimes(2);
    expect(fallbackSpy).toHaveBeenLastCalledWith(false);
  });

  it("resolves canvas scroll target and cross-pane selection payloads accurately", () => {
    const tree = makeSampleTagTree();
    const h1 = findTagNodeById(tree, "tag-h1")!;
    const th = findTagNodeById(tree, "tag-th-1")!;

    const failIssue: AuditIssue = {
      id: "issue-tbl-scope",
      ruleId: "PDFUA-TBL-003",
      standard: "PDF/UA-1",
      clause: "ISO 14289-1 §7.5",
      severity: "fail",
      category: "tables",
      whatFailed: "Missing /Scope",
      expected: "/Scope",
      fix: "Add /Scope",
      message: "[PDFUA-TBL-003] — Missing /Scope. Expected: /Scope. Fix: Add /Scope.",
      page: 2,
      tagNodeId: "tag-th-1",
      bbox: th.bbox,
    };

    const docIssue: AuditIssue = {
      id: "rule-lang",
      ruleId: "PDFUA-LANG-001",
      standard: "PDF/UA-1",
      clause: "ISO 14289-1 §7.2",
      severity: "fail",
      category: "metadata",
      whatFailed: "Missing /Lang",
      expected: "BCP-47",
      fix: "Set /Lang",
      message: "[PDFUA-LANG-001] — Missing /Lang. Expected: BCP-47. Fix: Set /Lang.",
    };

    // Tag selection without issues preserves activeTab; with issues switches to "issues".
    expect(buildSelectionForTag(h1, "screen-reader")).toEqual({
      selectedTagId: "tag-h1",
      selectedIssueId: null,
      currentPage: 1,
      activeTab: "screen-reader",
    });
    expect(buildSelectionForTag(th, "screen-reader")).toEqual({
      selectedTagId: "tag-th-1",
      selectedIssueId: "issue-tbl-scope",
      currentPage: 2,
      activeTab: "issues",
    });

    // Document-level issue clears stale tag selection and preserves currentPage when issue.page is omitted.
    expect(buildSelectionForIssue(docIssue, 3)).toEqual({
      selectedIssueId: "rule-lang",
      selectedTagId: null,
      currentPage: 3,
      activeTab: "issues",
    });

    // Screen reader and figure focus link tag, page, and linked issue.
    expect(
      buildSelectionForScreenReaderItem(
        {
          index: 2,
          tagNodeId: "tag-th-1",
          page: 2,
          role: "column header",
          text: "Amount",
          severity: "fail",
        },
        tree,
      ),
    ).toEqual({
      selectedTagId: "tag-th-1",
      selectedIssueId: "issue-tbl-scope",
      currentPage: 2,
    });

    expect(buildSelectionForFigureFocus("tag-th-1", 2, tree)).toEqual({
      selectedTagId: "tag-th-1",
      selectedIssueId: "issue-tbl-scope",
      currentPage: 2,
    });

    // Canvas target prefers visible fail box and falls back to reading-order box.
    expect(
      resolveCanvasScrollTargetKey({
        selectedIssueId: "issue-tbl-scope",
        selectedTagId: "tag-th-1",
        showFailBoxes: true,
        showReadingOrder: true,
        failIssuesOnPage: [failIssue],
        readingOrderBoxes: [th],
      }),
    ).toEqual({ kind: "issue", id: "issue-tbl-scope" });

    expect(
      resolveCanvasScrollTargetKey({
        selectedIssueId: "issue-tbl-scope",
        selectedTagId: "tag-th-1",
        showFailBoxes: false,
        showReadingOrder: true,
        failIssuesOnPage: [failIssue],
        readingOrderBoxes: [th],
      }),
    ).toEqual({ kind: "tag", id: "tag-th-1" });
  });
});

describe("U2 TagTreePanel & InspectorPanel SSR markup verification", () => {
  it("renders synced tree aria attributes, #0F766E highlights, and derived form values on first render", async () => {
    const brokenReport = await auditPdfBytes(
      await buildBrokenInvoiceSamplePdf(),
      "DEMO-broken-corporate-invoice.pdf",
    );
    const strings = UI_STRINGS.EN;
    const figNodeId = brokenReport.missingAltFigures[0].tagNodeId;
    const altIssue = brokenReport.issues.find(
      (i) => i.ruleId === "PDFUA-ALT-001",
    )!;

    const treeHtml = renderToStaticMarkup(
      React.createElement(TagTreePanel, {
        report: brokenReport,
        strings,
        selectedTagId: figNodeId,
        onSelectTag: () => {},
      }),
    );
    expect(treeHtml).toContain('role="tree"');
    expect(treeHtml).toContain('role="treeitem"');
    expect(treeHtml).toContain(`data-tag-id="${figNodeId}"`);
    expect(treeHtml).toContain('aria-selected="true"');
    expect(treeHtml).toContain("#0F766E");

    const issuesHtml = renderToStaticMarkup(
      React.createElement(InspectorPanel, {
        report: brokenReport,
        strings,
        activeTab: "issues",
        onTabChange: () => {},
        selectedTagId: figNodeId,
        selectedIssueId: altIssue.id,
        onSelectIssue: () => {},
        onApplyQuickFix: async () => {},
        onDownloadPatched: () => {},
        isPatching: false,
        isPatched: false,
      }),
    );
    expect(issuesHtml).toContain('id="issue-search-input"');
    expect(issuesHtml).toContain(`data-issue-id="${altIssue.id}"`);
    expect(issuesHtml).toContain('aria-current="true"');

    const srHtml = renderToStaticMarkup(
      React.createElement(InspectorPanel, {
        report: brokenReport,
        strings,
        activeTab: "screen-reader",
        onTabChange: () => {},
        selectedTagId: figNodeId,
        selectedIssueId: altIssue.id,
        onSelectIssue: () => {},
        onApplyQuickFix: async () => {},
        onDownloadPatched: () => {},
        isPatching: false,
        isPatched: false,
      }),
    );
    expect(srHtml).toContain('aria-current="step"');
    expect(srHtml).toContain("data-sr-index=");

    const qfHtml = renderToStaticMarkup(
      React.createElement(InspectorPanel, {
        report: brokenReport,
        strings,
        activeTab: "quick-fix",
        onTabChange: () => {},
        selectedTagId: figNodeId,
        selectedIssueId: altIssue.id,
        onSelectIssue: () => {},
        onApplyQuickFix: async () => {},
        onDownloadPatched: () => {},
        isPatching: false,
        isPatched: false,
      }),
    );
    expect(qfHtml).toContain(`data-qf-alt-tag="${figNodeId}"`);
    expect(qfHtml).toContain('value="DEMO broken corporate invoice"');
    expect(qfHtml).toContain('value="en-US"');
    expect(qfHtml).not.toContain('data-testid="quickfix-signature-warning"');

    const signedReport: AuditReport = {
      ...brokenReport,
      metadata: { ...brokenReport.metadata, hasDigitalSignature: true },
      classification: brokenReport.classification
        ? { ...brokenReport.classification, hasDigitalSignature: true }
        : undefined,
    };
    const signedQfHtml = renderToStaticMarkup(
      React.createElement(InspectorPanel, {
        report: signedReport,
        strings,
        activeTab: "quick-fix",
        onTabChange: () => {},
        selectedTagId: figNodeId,
        selectedIssueId: altIssue.id,
        onSelectIssue: () => {},
        onApplyQuickFix: async () => {},
        onDownloadPatched: () => {},
        isPatching: false,
        isPatched: false,
      }),
    );
    expect(signedQfHtml).toContain('data-testid="quickfix-signature-warning"');
    expect(signedQfHtml).toContain('id="qf-sig-ack"');
    expect(signedQfHtml).toContain(strings.sigWarningTitle);
    expect(signedQfHtml).toMatch(/<button[^>]*disabled=""[^>]*>.*Apply &amp; Re-audit/s);
  });
});
