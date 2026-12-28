import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, FileWarning } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { summarizeFontStatus, type FontCheckStatus } from "@/core/diagnostics";
import type { UiStrings } from "@/core/i18n";
import type { AuditReport, TagNode } from "@/core/types";
import { cn } from "@/lib/utils";
import {
  computeEffectiveCollapsedIds,
  scrollElementIntoViewSafely,
  setTreeNodeCollapsed,
  toggleTreeNodeCollapsed,
  type TreeCollapseState,
} from "./paneSync";

const EMPTY_TAG_TREE: TagNode[] = [];

interface TagTreePanelProps {
  report: AuditReport | null;
  strings: UiStrings;
  selectedTagId: string | null;
  onSelectTag: (node: TagNode) => void;
}

function nodeStatusBadge(node: TagNode): React.ReactNode {
  if (node.isArtifact) {
    return <Badge variant="artifact">ART</Badge>;
  }
  if (node.status === "fail") {
    return <Badge variant="fail">FAIL</Badge>;
  }
  if (node.status === "warn") {
    return <Badge variant="warn">WARN</Badge>;
  }
  return null;
}

function TreeRow({
  node,
  depth,
  selectedTagId,
  collapsedIds,
  onSelectTag,
  onToggleExpand,
  onSetExpanded,
  registerItemRef,
}: {
  node: TagNode;
  depth: number;
  selectedTagId: string | null;
  collapsedIds: Set<string>;
  onSelectTag: (node: TagNode) => void;
  onToggleExpand: (nodeId: string) => void;
  onSetExpanded: (nodeId: string, expanded: boolean) => void;
  registerItemRef: (nodeId: string, el: HTMLButtonElement | null) => void;
}) {
  const hasChildren = node.children.length > 0;
  const expanded = !collapsedIds.has(node.id);
  const isSelected = node.id === selectedTagId;

  const itemRef = useCallback(
    (el: HTMLButtonElement | null) => {
      registerItemRef(node.id, el);
    },
    [node.id, registerItemRef],
  );

  const snippet = node.alt
    ? `alt="${node.alt.slice(0, 34)}${node.alt.length > 34 ? "..." : ""}"`
    : node.actualText
      ? node.actualText.slice(0, 36)
      : node.title
        ? node.title.slice(0, 36)
        : "";

  return (
    <li role="none">
      <div
        style={{ paddingLeft: `${8 + depth * 12}px` }}
        className={cn(
          "group flex w-full items-center gap-1 pr-2 text-left text-[11px] transition-colors border-l-2",
          isSelected
            ? "border-[#0F766E] bg-[#F0FDFA] text-[#0F172A] ring-1 ring-inset ring-[#99F6E4]"
            : node.status === "fail"
              ? "border-[#DC2626] bg-[#FEF2F2]/50 hover:bg-[#FEF2F2]"
              : "border-transparent hover:bg-[#F8FAFC] text-[#334155]",
        )}
      >
        {hasChildren ? (
          <button
            type="button"
            aria-label={expanded ? `Collapse ${node.type}` : `Expand ${node.type}`}
            aria-expanded={expanded}
            onClick={(e) => {
              e.stopPropagation();
              onToggleExpand(node.id);
            }}
            className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] hover:bg-[#E2E8F0] text-[#64748B] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]"
          >
            {expanded ? (
              <ChevronDown className="h-3 w-3" />
            ) : (
              <ChevronRight className="h-3 w-3" />
            )}
          </button>
        ) : (
          <span className="inline-block w-4 shrink-0" />
        )}

        <button
          ref={itemRef}
          type="button"
          role="treeitem"
          data-tag-id={node.id}
          aria-selected={isSelected}
          aria-expanded={hasChildren ? expanded : undefined}
          onClick={() => onSelectTag(node)}
          onKeyDown={(e) => {
            if (hasChildren && e.key === "ArrowRight" && !expanded) {
              e.preventDefault();
              onSetExpanded(node.id, true);
            } else if (hasChildren && e.key === "ArrowLeft" && expanded) {
              e.preventDefault();
              onSetExpanded(node.id, false);
            }
          }}
          className="flex flex-1 min-w-0 items-center gap-1.5 py-1 text-left cursor-pointer rounded-[3px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] focus-visible:ring-inset"
        >
          {node.readingOrder !== null && (
            <span className="inline-flex h-4 min-w-[18px] shrink-0 items-center justify-center rounded-[3px] bg-[#0F766E] px-1 font-mono text-[9px] font-semibold text-white tabular-nums">
              {node.readingOrder}
            </span>
          )}

          <span
            className={cn(
              "font-mono text-[11px] font-semibold shrink-0",
              node.isArtifact ? "text-[#64748B]" : "text-[#0F172A]",
            )}
          >
            &lt;{node.type}&gt;
          </span>

          {snippet && (
            <span className="truncate text-[10px] text-[#64748B] flex-1 min-w-0">
              {snippet}
            </span>
          )}

          <span className="ml-auto shrink-0 flex items-center gap-1">
            {nodeStatusBadge(node)}
          </span>
        </button>
      </div>

      {hasChildren && expanded && (
        <ul role="group">
          {node.children.map((child) => (
            <TreeRow
              key={child.id}
              node={child}
              depth={depth + 1}
              selectedTagId={selectedTagId}
              collapsedIds={collapsedIds}
              onSelectTag={onSelectTag}
              onToggleExpand={onToggleExpand}
              onSetExpanded={onSetExpanded}
              registerItemRef={registerItemRef}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

export function TagTreePanel({
  report,
  strings,
  selectedTagId,
  onSelectTag,
}: TagTreePanelProps) {
  const [collapseState, setCollapseState] = useState<TreeCollapseState | null>(
    null,
  );
  const itemRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const tagTree = useMemo(
    () => report?.tagTree ?? EMPTY_TAG_TREE,
    [report],
  );
  const collapsedIds = computeEffectiveCollapsedIds(
    collapseState,
    tagTree,
    selectedTagId,
  );

  const handleToggleExpand = useCallback(
    (nodeId: string) => {
      setCollapseState((prev) =>
        toggleTreeNodeCollapsed(prev, tagTree, selectedTagId, nodeId),
      );
    },
    [tagTree, selectedTagId],
  );

  const handleSetExpanded = useCallback(
    (nodeId: string, expanded: boolean) => {
      setCollapseState((prev) =>
        setTreeNodeCollapsed(prev, tagTree, selectedTagId, nodeId, !expanded),
      );
    },
    [tagTree, selectedTagId],
  );

  const registerItemRef = useCallback(
    (nodeId: string, el: HTMLButtonElement | null) => {
      if (el) {
        itemRefs.current.set(nodeId, el);
      } else {
        itemRefs.current.delete(nodeId);
      }
    },
    [],
  );

  useEffect(() => {
    if (!selectedTagId) return;
    scrollElementIntoViewSafely(itemRefs.current.get(selectedTagId));
  }, [selectedTagId, report]);

  return (
    <aside className="flex flex-col min-h-0 border-r border-[#CBD5E1] bg-white">
      <div className="flex items-center justify-between border-b border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#334155]">
          {strings.panelTagTree}
        </span>
        {report && (
          <span className="font-mono text-[10px] text-[#64748B] tabular-nums">
            {report.flatReadingOrder.length} ord · {report.summary.artifactsCount} art
          </span>
        )}
      </div>

      <div className="flex-1 overflow-y-auto py-1">
        {!report ? (
          <div className="p-4 text-xs text-[#64748B]">{strings.dropHint}</div>
        ) : report.tagTree.length === 0 ? (
          <div className="m-3 rounded-[4px] border border-[#FCA5A5] bg-[#FEF2F2] p-3 text-xs text-[#991B1B] flex items-start gap-2">
            <FileWarning className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{strings.noTagTree}</span>
          </div>
        ) : (
          <ul role="tree" aria-label={strings.panelTagTree}>
            {report.tagTree.map((root) => (
              <TreeRow
                key={root.id}
                node={root}
                depth={0}
                selectedTagId={selectedTagId}
                collapsedIds={collapsedIds}
                onSelectTag={onSelectTag}
                onToggleExpand={handleToggleExpand}
                onSetExpanded={handleSetExpanded}
                registerItemRef={registerItemRef}
              />
            ))}
          </ul>
        )}
      </div>

      {report && (() => {
        const fontSummary = summarizeFontStatus(report);
        const statusClass = (status: FontCheckStatus) =>
          status === "pass"
            ? "text-[#065F46] font-semibold"
            : status === "warn"
              ? "text-[#92400E] font-semibold"
              : status === "fail"
                ? "text-[#991B1B] font-semibold"
                : "text-[#64748B] font-semibold";
        const embedLabel =
          fontSummary.embeddingStatus === "none"
            ? "n/a"
            : fontSummary.embeddingStatus === "pass"
              ? fontSummary.total > 0
                ? `${fontSummary.embeddedCount}/${fontSummary.total} ok`
                : "pass"
              : fontSummary.embeddingStatus === "warn"
                ? `${fontSummary.unembeddedStd14Count} std14 warn`
                : `${fontSummary.unembeddedCustomCount} missing`;
        const unicodeLabel =
          fontSummary.toUnicodeStatus === "none"
            ? "n/a"
            : fontSummary.toUnicodeStatus === "pass"
              ? fontSummary.total > 0
                ? `${fontSummary.extractableEncodingCount}/${fontSummary.total} ok`
                : "pass"
              : `${fontSummary.unmappedCount} unmapped`;

        return (
          <div className="border-t border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-[10px] font-mono text-[#475569] space-y-1 tabular-nums">
            <div className="flex justify-between">
              <span>/MarkInfo /Marked</span>
              <span className={report.metadata.markInfoMarked ? "text-[#065F46] font-semibold" : "text-[#991B1B] font-semibold"}>
                {String(report.metadata.markInfoMarked ?? "missing")}
              </span>
            </div>
            <div className="flex justify-between">
              <span>/Lang</span>
              <span className={report.metadata.lang ? "text-[#065F46] font-semibold" : "text-[#991B1B] font-semibold"}>
                {report.metadata.lang ?? "missing"}
              </span>
            </div>
            <div className="flex justify-between">
              <span>DisplayDocTitle</span>
              <span className={report.metadata.displayDocTitle ? "text-[#065F46] font-semibold" : "text-[#991B1B] font-semibold"}>
                {String(report.metadata.displayDocTitle ?? "missing")}
              </span>
            </div>
            <div className="flex justify-between">
              <span>pdfuaid:part</span>
              <span className={report.metadata.pdfuaidPart === "1" ? "text-[#065F46] font-semibold" : "text-[#991B1B] font-semibold"}>
                {report.metadata.pdfuaidPart ?? "missing"}
              </span>
            </div>
            <div className="flex justify-between border-t border-[#E2E8F0] pt-1">
              <span>{strings.metaFontEmbedding}</span>
              <span className={statusClass(fontSummary.embeddingStatus)} data-testid="meta-font-embedding">
                {embedLabel}
              </span>
            </div>
            <div className="flex justify-between">
              <span>{strings.metaToUnicode}</span>
              <span className={statusClass(fontSummary.toUnicodeStatus)} data-testid="meta-to-unicode">
                {unicodeLabel}
              </span>
            </div>
          </div>
        );
      })()}
    </aside>
  );
}
