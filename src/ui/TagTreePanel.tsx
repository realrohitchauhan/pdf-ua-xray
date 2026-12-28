import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, FileWarning } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { summarizeFontStatus, type FontCheckStatus } from "@/core/diagnostics";
import type { UiStrings } from "@/core/i18n";
import type { AuditReport, TagNode } from "@/core/types";
import { cn } from "@/lib/utils";
import {
  flattenVisibleTree,
  resolveActiveTreeId,
  resolveTreeKeyAction,
} from "@/ui/treeNav";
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

interface TreeRowProps {
  node: TagNode;
  depth: number;
  level: number;
  posInSet: number;
  setSize: number;
  collapsedIds: ReadonlySet<string>;
  selectedTagId: string | null;
  activeFocusId: string | null;
  onToggleExpand: (nodeId: string) => void;
  onSelectTag: (node: TagNode) => void;
  onFocusNode: (nodeId: string) => void;
  onTreeKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>, nodeId: string) => void;
  registerItemRef: (nodeId: string, el: HTMLButtonElement | null) => void;
}

function TreeRow({
  node,
  depth,
  level,
  posInSet,
  setSize,
  collapsedIds,
  selectedTagId,
  activeFocusId,
  onToggleExpand,
  onSelectTag,
  onFocusNode,
  onTreeKeyDown,
  registerItemRef,
}: TreeRowProps) {
  const hasChildren = node.children.length > 0;
  const expanded = hasChildren ? !collapsedIds.has(node.id) : false;
  const isSelected = node.id === selectedTagId;
  const isFocusable = node.id === activeFocusId;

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
            tabIndex={-1}
            aria-hidden="true"
            onClick={(e) => {
              e.stopPropagation();
              onToggleExpand(node.id);
              onFocusNode(node.id);
            }}
            className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] hover:bg-[#E2E8F0] text-[#64748B] cursor-pointer"
          >
            {expanded ? (
              <ChevronDown className="h-3 w-3" />
            ) : (
              <ChevronRight className="h-3 w-3" />
            )}
          </button>
        ) : (
          <span className="inline-block w-4 shrink-0" aria-hidden="true" />
        )}

        <button
          ref={itemRef}
          type="button"
          role="treeitem"
          data-tag-id={node.id}
          tabIndex={isFocusable ? 0 : -1}
          aria-selected={isSelected}
          aria-expanded={hasChildren ? expanded : undefined}
          aria-level={level}
          aria-posinset={posInSet}
          aria-setsize={setSize}
          onFocus={() => onFocusNode(node.id)}
          onClick={() => {
            onFocusNode(node.id);
            onSelectTag(node);
          }}
          onKeyDown={(e) => onTreeKeyDown(e, node.id)}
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
          {node.children.map((child, idx) => (
            <TreeRow
              key={child.id}
              node={child}
              depth={depth + 1}
              level={level + 1}
              posInSet={idx + 1}
              setSize={node.children.length}
              collapsedIds={collapsedIds}
              selectedTagId={selectedTagId}
              activeFocusId={activeFocusId}
              onToggleExpand={onToggleExpand}
              onSelectTag={onSelectTag}
              onFocusNode={onFocusNode}
              onTreeKeyDown={onTreeKeyDown}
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
  const [focusState, setFocusState] = useState<{
    report: AuditReport | null;
    focusedId: string | null;
  }>({
    report,
    focusedId: null,
  });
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
  const focusedId = focusState.report === report ? focusState.focusedId : null;

  const visibleItems = useMemo(
    () => flattenVisibleTree(tagTree, collapsedIds),
    [tagTree, collapsedIds],
  );

  const activeFocusId = useMemo(
    () => resolveActiveTreeId(visibleItems, focusedId, selectedTagId),
    [visibleItems, focusedId, selectedTagId],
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

  const handleFocusNode = useCallback(
    (nodeId: string) => {
      setFocusState({ report, focusedId: nodeId });
    },
    [report],
  );

  const handleToggleExpand = useCallback(
    (nodeId: string) => {
      setCollapseState((prev) =>
        toggleTreeNodeCollapsed(prev, tagTree, selectedTagId, nodeId),
      );
    },
    [tagTree, selectedTagId],
  );

  const handleTreeKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>, nodeId: string) => {
      const action = resolveTreeKeyAction(e.key, nodeId, visibleItems, {
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
      });

      if (action.type === "none") return;

      e.preventDefault();
      switch (action.type) {
        case "focus":
          handleFocusNode(action.id);
          itemRefs.current.get(action.id)?.focus();
          break;
        case "expand":
          setCollapseState((prev) =>
            setTreeNodeCollapsed(prev, tagTree, selectedTagId, action.id, false),
          );
          handleFocusNode(action.id);
          break;
        case "collapse":
          setCollapseState((prev) =>
            setTreeNodeCollapsed(prev, tagTree, selectedTagId, action.id, true),
          );
          handleFocusNode(action.id);
          break;
        case "expand-siblings":
          setCollapseState((prev) => {
            let next = prev;
            for (const id of action.ids) {
              next = setTreeNodeCollapsed(next, tagTree, selectedTagId, id, false);
            }
            return next;
          });
          handleFocusNode(nodeId);
          break;
        case "select":
          handleFocusNode(action.node.id);
          onSelectTag(action.node);
          break;
      }
    },
    [visibleItems, tagTree, selectedTagId, handleFocusNode, onSelectTag],
  );

  return (
    <aside
      aria-label={strings.panelTagTree}
      className="flex flex-col min-h-0 border-r border-[#CBD5E1] bg-white"
    >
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
            <FileWarning className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{strings.noTagTree}</span>
          </div>
        ) : (
          <ul role="tree" aria-label={strings.panelTagTree}>
            {report.tagTree.map((root, idx) => (
              <TreeRow
                key={root.id}
                node={root}
                depth={0}
                level={1}
                posInSet={idx + 1}
                setSize={report.tagTree.length}
                collapsedIds={collapsedIds}
                selectedTagId={selectedTagId}
                activeFocusId={activeFocusId}
                onToggleExpand={handleToggleExpand}
                onSelectTag={onSelectTag}
                onFocusNode={handleFocusNode}
                onTreeKeyDown={handleTreeKeyDown}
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
