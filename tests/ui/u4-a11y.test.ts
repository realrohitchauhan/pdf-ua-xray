import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { UI_STRINGS } from "../../src/core/i18n";
import type { AuditReport, TagNode } from "../../src/core/types";
import { InspectorPanel } from "../../src/ui/InspectorPanel";
import { TagTreePanel } from "../../src/ui/TagTreePanel";
import {
  formatActionErrorAnnouncement,
  formatAuditAnnouncement,
} from "../../src/ui/announcements";
import {
  flattenVisibleTree,
  resolveActiveTreeId,
  resolveTreeKeyAction,
} from "../../src/ui/treeNav";

function makeNode(
  id: string,
  type: string,
  children: TagNode[] = [],
  overrides: Partial<TagNode> = {},
): TagNode {
  return {
    id,
    type,
    page: 1,
    isArtifact: false,
    readingOrder: 1,
    status: "pass",
    issueIds: [],
    children,
    ...overrides,
  };
}

function makeSampleTree(): TagNode[] {
  return [
    makeNode("doc", "Document", [
      makeNode("h1", "H1", [], { readingOrder: 1, actualText: "Invoice Title" }),
      makeNode("sect", "Sect", [
        makeNode("p1", "P", [], { readingOrder: 2, actualText: "Line item" }),
        makeNode("fig1", "Figure", [], {
          readingOrder: 3,
          status: "fail",
          issueIds: ["issue-alt-1"],
        }),
      ]),
      makeNode("table", "Table", [
        makeNode("tr", "TR", [
          makeNode("th", "TH", [], { readingOrder: 4, actualText: "Total" }),
        ]),
      ]),
    ]),
  ];
}

function makeSampleReport(overrides: Partial<AuditReport> = {}): AuditReport {
  const tagTree = makeSampleTree();
  return {
    generatedAt: "2026-12-28T00:00:00.000Z",
    engineVersion: "0.1.0",
    metadata: {
      fileName: "broken-invoice.pdf",
      fileSizeBytes: 2048,
      pageCount: 1,
      isTagged: true,
      markInfoMarked: true,
      hasStructTreeRoot: true,
      lang: "en-US",
      title: "Invoice",
      displayDocTitle: true,
      xmpPresent: false,
      pdfuaidPart: null,
      pdfuaidConformance: null,
      xmpTitle: null,
      producer: null,
    },
    summary: {
      totalChecks: 6,
      pass: 3,
      warn: 1,
      fail: 2,
      score: 50,
      isCompliant: false,
      figuresTotal: 1,
      figuresMissingAlt: 1,
      tablesTotal: 1,
      headingsCount: 1,
      artifactsCount: 0,
      contrastChecked: false,
    },
    issues: [
      {
        id: "issue-alt-1",
        ruleId: "PDFUA-ALT-001",
        standard: "PDF/UA-1",
        clause: "7.3",
        category: "alt-text",
        severity: "fail",
        whatFailed: "Figure lacks /Alt text.",
        expected: "Non-empty /Alt.",
        fix: "Provide alt text.",
        message:
          "[PDFUA-ALT-001] — Figure lacks /Alt text. Expected: Non-empty /Alt. Fix: Provide alt text.",
        page: 1,
        tagNodeId: "fig1",
        fixable: true,
      },
    ],
    tagTree,
    flatReadingOrder: [],
    screenReaderFlow: [
      {
        index: 1,
        role: "H1",
        text: "Invoice Title",
        page: 1,
        tagNodeId: "h1",
        severity: "pass",
      },
      {
        index: 2,
        role: "Figure",
        text: "Missing alt text",
        page: 1,
        tagNodeId: "fig1",
        severity: "fail",
      },
    ],
    missingAltFigures: [],
    pageSizes: [{ page: 1, widthPt: 612, heightPt: 792 }],
    ...overrides,
  };
}

describe("ui/treeNav (WAI-ARIA TreeView keyboard navigation)", () => {
  it("flattens visible nodes with ARIA level, parent, posInSet, and setSize", () => {
    const tree = makeSampleTree();
    const expanded = flattenVisibleTree(tree, new Set());
    expect(expanded.map((item) => item.node.id)).toEqual([
      "doc",
      "h1",
      "sect",
      "p1",
      "fig1",
      "table",
      "tr",
      "th",
    ]);

    const sect = expanded.find((item) => item.node.id === "sect")!;
    expect(sect.level).toBe(2);
    expect(sect.parentId).toBe("doc");
    expect(sect.posInSet).toBe(2);
    expect(sect.setSize).toBe(3);
    expect(sect.hasChildren).toBe(true);
    expect(sect.expanded).toBe(true);

    const collapsed = flattenVisibleTree(tree, new Set(["sect"]));
    expect(collapsed.map((item) => item.node.id)).toEqual([
      "doc",
      "h1",
      "sect",
      "table",
      "tr",
      "th",
    ]);
    expect(collapsed.find((item) => item.node.id === "sect")!.expanded).toBe(false);
  });

  it("guards against cyclic TagNode references", () => {
    const root = makeNode("root", "Document");
    const child = makeNode("child", "Sect", [root]);
    root.children.push(child);

    const flat = flattenVisibleTree([root], new Set());
    expect(flat.map((item) => item.node.id)).toEqual(["root", "child"]);
  });

  it("resolves a single roving tabindex target cleanly", () => {
    const flat = flattenVisibleTree(makeSampleTree(), new Set(["sect"]));
    expect(resolveActiveTreeId([], null, null)).toBeNull();
    expect(resolveActiveTreeId(flat, "table", "h1")).toBe("table");
    expect(resolveActiveTreeId(flat, "fig1", "h1")).toBe("h1");
    expect(resolveActiveTreeId(flat, "fig1", "p1")).toBe("doc");
  });

  it("handles ArrowUp, ArrowDown, ArrowRight, ArrowLeft, Home, End, *, Enter, Space, and type-ahead", () => {
    const tree = makeSampleTree();
    const collapsed = flattenVisibleTree(tree, new Set(["sect", "table"]));

    expect(resolveTreeKeyAction("ArrowDown", "doc", collapsed)).toEqual({
      type: "focus",
      id: "h1",
    });
    expect(resolveTreeKeyAction("ArrowUp", "doc", collapsed)).toEqual({
      type: "none",
    });
    expect(resolveTreeKeyAction("ArrowDown", "table", collapsed)).toEqual({
      type: "none",
    });
    expect(resolveTreeKeyAction("ArrowRight", "sect", collapsed)).toEqual({
      type: "expand",
      id: "sect",
    });
    expect(resolveTreeKeyAction("ArrowRight", "doc", collapsed)).toEqual({
      type: "focus",
      id: "h1",
    });
    expect(resolveTreeKeyAction("ArrowRight", "h1", collapsed)).toEqual({
      type: "none",
    });
    expect(resolveTreeKeyAction("ArrowLeft", "doc", collapsed)).toEqual({
      type: "collapse",
      id: "doc",
    });
    expect(resolveTreeKeyAction("ArrowLeft", "sect", collapsed)).toEqual({
      type: "focus",
      id: "doc",
    });
    expect(resolveTreeKeyAction("Home", "table", collapsed)).toEqual({
      type: "focus",
      id: "doc",
    });
    expect(resolveTreeKeyAction("End", "doc", collapsed)).toEqual({
      type: "focus",
      id: "table",
    });
    expect(resolveTreeKeyAction("*", "sect", collapsed)).toEqual({
      type: "expand-siblings",
      ids: ["sect", "table"],
    });
    expect(resolveTreeKeyAction("Enter", "h1", collapsed).type).toBe("select");
    expect(resolveTreeKeyAction(" ", "h1", collapsed).type).toBe("select");

    const expanded = flattenVisibleTree(tree, new Set());
    expect(resolveTreeKeyAction("f", "doc", expanded)).toEqual({
      type: "focus",
      id: "fig1",
    });
    // Wraps around from end back to start
    expect(resolveTreeKeyAction("h", "th", expanded)).toEqual({
      type: "focus",
      id: "h1",
    });
    // Ignores keyboard shortcuts with modifiers (e.g. Ctrl+K)
    expect(
      resolveTreeKeyAction("t", "doc", expanded, { ctrlKey: true }),
    ).toEqual({ type: "none" });
  });
});

describe("ui/announcements (live-region message formatters)", () => {
  it("formats audit completion and Quick-Fix re-audit announcements per locale", () => {
    const report = makeSampleReport();
    const auditMsg = formatAuditAnnouncement(report, UI_STRINGS.EN);
    expect(auditMsg).toContain("Audit complete: broken-invoice.pdf.");
    expect(auditMsg).toContain("Action Required.");
    expect(auditMsg).toContain("Score 50%, 2 fail, 1 warn, 3 pass.");

    const patchedMsg = formatAuditAnnouncement(
      makeSampleReport({
        metadata: { ...report.metadata, fileName: "broken-invoice-patched.pdf" },
        summary: { ...report.summary, fail: 0, warn: 0, pass: 8, score: 100, isCompliant: true },
      }),
      UI_STRINGS.EN,
      { isPatched: true },
    );
    expect(patchedMsg).toContain("Quick-Fix applied and re-audited: broken-invoice-patched.pdf.");
    expect(patchedMsg).toContain("PDF/UA-1 Preflight Ready.");
    expect(patchedMsg).toContain("Score 100%, 0 fail, 0 warn, 8 pass.");

    const deMsg = formatAuditAnnouncement(report, UI_STRINGS.DE);
    expect(deMsg).toContain("Prüfung abgeschlossen: broken-invoice.pdf.");
  });

  it("formats error alert messages cleanly for Error, string, and unknown values", () => {
    expect(
      formatActionErrorAnnouncement(new Error("Encrypted PDF"), "Error"),
    ).toBe("Error: Encrypted PDF");
    expect(formatActionErrorAnnouncement("Parse failed", "Error")).toBe(
      "Error: Parse failed",
    );
    expect(formatActionErrorAnnouncement(42, "Fehler")).toBe(
      "Fehler: Unexpected error.",
    );
  });
});

describe("ui ARIA markup (TagTreePanel & InspectorPanel SSR)", () => {
  it("renders TagTreePanel with aria-expanded, aria-level/posinset/setsize, and single roving tabIndex=0", () => {
    const report = makeSampleReport();
    const html = renderToStaticMarkup(
      createElement(TagTreePanel, {
        report,
        strings: UI_STRINGS.EN,
        selectedTagId: "fig1",
        onSelectTag: () => {},
      }),
    );

    expect(html).toContain('role="tree"');
    expect(html).toContain('aria-label="Structure Tag Tree"');
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('aria-level="3"');
    expect(html).toContain('aria-posinset="2"');
    expect(html).toContain('aria-setsize="2"');

    // Exactly one treeitem holds tabindex="0" across the entire tree.
    const tabZeroCount = (
      html.match(/role="treeitem"[^>]*tabindex="0"|tabindex="0"[^>]*role="treeitem"/g) ?? []
    ).length;
    expect(tabZeroCount).toBe(1);
    expect((html.match(/tabindex="0"/g) ?? []).length).toBe(1);
    expect(html).toContain('tabindex="-1"');

    // Only the 4 parent nodes (Document, Sect, Table, TR) carry aria-expanded.
    expect((html.match(/aria-expanded="true"/g) ?? []).length).toBe(4);
    expect(html).not.toContain('aria-expanded="false"');
  });

  it("renders InspectorPanel with labeled landmarks, filter group, aria-pressed issue cards, and keyboard-accessible SR flow buttons", () => {
    const report = makeSampleReport();
    const issuesHtml = renderToStaticMarkup(
      createElement(InspectorPanel, {
        report,
        strings: UI_STRINGS.EN,
        activeTab: "issues",
        onTabChange: () => {},
        selectedIssueId: "issue-alt-1",
        onSelectIssue: () => {},
        onApplyQuickFix: async () => {},
        onDownloadPatched: () => {},
        isPatching: false,
        isPatched: false,
      }),
    );

    expect(issuesHtml).toContain('aria-label="Inspector Panel"');
    expect(issuesHtml).toContain('aria-label="Inspector views"');
    expect(issuesHtml).toContain('role="group" aria-label="Filter by severity"');
    expect(issuesHtml).toContain('aria-live="polite"');
    expect(issuesHtml).toContain('aria-pressed="true"');

    const srHtml = renderToStaticMarkup(
      createElement(InspectorPanel, {
        report,
        strings: UI_STRINGS.EN,
        activeTab: "screen-reader",
        onTabChange: () => {},
        selectedIssueId: null,
        onSelectIssue: () => {},
        onApplyQuickFix: async () => {},
        onDownloadPatched: () => {},
        isPatching: false,
        isPatched: false,
      }),
    );

    expect(srHtml).toContain('<ol aria-label="Linear Screen-Reader Flow"');
    expect(srHtml).toContain('<button type="button"');
    expect(srHtml).toContain('aria-pressed="false"');
  });
});
