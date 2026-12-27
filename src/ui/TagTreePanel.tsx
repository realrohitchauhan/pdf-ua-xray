import React, { useState } from "react";
import { ChevronDown, ChevronRight, FileWarning } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { UiStrings } from "@/core/i18n";
import type { AuditReport, TagNode } from "@/core/types";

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
  onSelectTag,
}: {
  node: TagNode;
  depth: number;
  selectedTagId: string | null;
  onSelectTag: (node: TagNode) => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const hasChildren = node.children.length > 0;
  const isSelected = node.id === selectedTagId;

  const snippet = node.alt
    ? `alt="${node.alt.slice(0, 34)}${node.alt.length > 34 ? "..." : ""}"`
    : node.actualText
      ? node.actualText.slice(0, 36)
      : node.title
        ? node.title.slice(0, 36)
        : "";

  return (
    <li>
      <button
        type="button"
        onClick={() => onSelectTag(node)}
        style={{ paddingLeft: `${8 + depth * 12}px` }}
        className={cn(
          "group flex w-full items-center gap-1.5 py-1 pr-2 text-left text-[11px] transition-colors border-l-2 cursor-pointer",
          isSelected
            ? "border-[#1D4ED8] bg-[#EFF6FF] text-[#0F172A]"
            : node.status === "fail"
              ? "border-[#DC2626] bg-[#FEF2F2]/50 hover:bg-[#FEF2F2]"
              : "border-transparent hover:bg-[#F8FAFC] text-[#334155]",
        )}
      >
        {hasChildren ? (
          <span
            role="presentation"
            onClick={(e) => {
              e.stopPropagation();
              setExpanded((prev) => !prev);
            }}
            className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] hover:bg-[#E2E8F0] text-[#64748B]"
          >
            {expanded ? (
              <ChevronDown className="h-3 w-3" />
            ) : (
              <ChevronRight className="h-3 w-3" />
            )}
          </span>
        ) : (
          <span className="inline-block w-4 shrink-0" />
        )}

        {node.readingOrder !== null && (
          <span className="inline-flex h-4 min-w-[18px] shrink-0 items-center justify-center rounded-[3px] bg-[#1D4ED8] px-1 font-mono text-[9px] font-semibold text-white tabular-nums">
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

      {hasChildren && expanded && (
        <ul>
          {node.children.map((child) => (
            <TreeRow
              key={child.id}
              node={child}
              depth={depth + 1}
              selectedTagId={selectedTagId}
              onSelectTag={onSelectTag}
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
          <ul>
            {report.tagTree.map((root) => (
              <TreeRow
                key={root.id}
                node={root}
                depth={0}
                selectedTagId={selectedTagId}
                onSelectTag={onSelectTag}
              />
            ))}
          </ul>
        )}
      </div>

      {report && (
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
        </div>
      )}
    </aside>
  );
}
