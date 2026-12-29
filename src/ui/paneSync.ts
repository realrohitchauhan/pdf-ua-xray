import type { AuditIssue, ScreenReaderItem, TagNode } from "@/core/types";

export interface TreeCollapseState {
  sourceTree: TagNode[];
  baseCollapsed: Set<string>;
  lastExpandedForTagId: string | null;
}

export interface ScrollableElement {
  scrollIntoView?: (arg?: boolean | ScrollIntoViewOptions) => void;
}

export interface PaneSelectionResult {
  selectedTagId: string | null;
  selectedIssueId: string | null;
  currentPage?: number;
  activeTab?: string;
}

export function findTagAncestorIds(
  roots: TagNode[],
  targetTagId: string | null,
): string[] {
  if (!targetTagId || roots.length === 0) return [];
  const visited = new Set<string>();

  const dfs = (nodes: TagNode[], path: string[]): string[] | null => {
    for (const node of nodes) {
      if (visited.has(node.id)) continue;
      visited.add(node.id);
      if (node.id === targetTagId) {
        return path;
      }
      if (node.children.length > 0) {
        const hit = dfs(node.children, [...path, node.id]);
        if (hit) return hit;
      }
    }
    return null;
  };

  return dfs(roots, []) ?? [];
}

export function findTagNodeById(
  roots: TagNode[],
  targetTagId: string | null,
): TagNode | null {
  if (!targetTagId || roots.length === 0) return null;
  const visited = new Set<string>();

  const dfs = (nodes: TagNode[]): TagNode | null => {
    for (const node of nodes) {
      if (visited.has(node.id)) continue;
      visited.add(node.id);
      if (node.id === targetTagId) return node;
      if (node.children.length > 0) {
        const hit = dfs(node.children);
        if (hit) return hit;
      }
    }
    return null;
  };

  return dfs(roots);
}

export function computeEffectiveCollapsedIds(
  state: TreeCollapseState | null,
  tagTree: TagNode[],
  selectedTagId: string | null,
): Set<string> {
  if (!state || state.sourceTree !== tagTree) {
    return new Set<string>();
  }

  if (!selectedTagId || state.lastExpandedForTagId === selectedTagId) {
    return state.baseCollapsed;
  }

  const ancestors = findTagAncestorIds(tagTree, selectedTagId);
  if (ancestors.length === 0) {
    return state.baseCollapsed;
  }

  const next = new Set(state.baseCollapsed);
  for (const id of ancestors) {
    next.delete(id);
  }
  return next;
}

export function setTreeNodeCollapsed(
  state: TreeCollapseState | null,
  tagTree: TagNode[],
  selectedTagId: string | null,
  nodeId: string,
  collapsed: boolean,
): TreeCollapseState {
  const effective = computeEffectiveCollapsedIds(state, tagTree, selectedTagId);
  const next = new Set(effective);
  if (collapsed) {
    next.add(nodeId);
  } else {
    next.delete(nodeId);
  }
  return {
    sourceTree: tagTree,
    baseCollapsed: next,
    lastExpandedForTagId: selectedTagId,
  };
}

export function toggleTreeNodeCollapsed(
  state: TreeCollapseState | null,
  tagTree: TagNode[],
  selectedTagId: string | null,
  nodeId: string,
): TreeCollapseState {
  const effective = computeEffectiveCollapsedIds(state, tagTree, selectedTagId);
  return setTreeNodeCollapsed(
    state,
    tagTree,
    selectedTagId,
    nodeId,
    !effective.has(nodeId),
  );
}

export function scrollElementIntoViewSafely(
  element: ScrollableElement | null | undefined,
  options?: { prefersReducedMotion?: boolean },
): boolean {
  if (!element || typeof element.scrollIntoView !== "function") {
    return false;
  }

  const reducedMotion =
    options?.prefersReducedMotion ??
    (typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  const behavior: ScrollBehavior = reducedMotion ? "auto" : "smooth";

  try {
    element.scrollIntoView({
      behavior,
      block: "nearest",
      inline: "nearest",
    });
    return true;
  } catch {
    try {
      element.scrollIntoView(false);
      return true;
    } catch {
      return false;
    }
  }
}

export function resolveCanvasScrollTargetKey(params: {
  selectedIssueId: string | null;
  selectedTagId: string | null;
  showFailBoxes: boolean;
  showReadingOrder: boolean;
  failIssuesOnPage: AuditIssue[];
  readingOrderBoxes: TagNode[];
}): { kind: "issue" | "tag"; id: string } | null {
  const {
    selectedIssueId,
    selectedTagId,
    showFailBoxes,
    showReadingOrder,
    failIssuesOnPage,
    readingOrderBoxes,
  } = params;

  if (
    showFailBoxes &&
    selectedIssueId &&
    failIssuesOnPage.some((issue) => issue.id === selectedIssueId)
  ) {
    return { kind: "issue", id: selectedIssueId };
  }

  if (
    showReadingOrder &&
    selectedTagId &&
    readingOrderBoxes.some((node) => node.id === selectedTagId)
  ) {
    return { kind: "tag", id: selectedTagId };
  }

  return null;
}

export function buildSelectionForTag(
  node: TagNode,
  currentTab: string,
): PaneSelectionResult {
  const hasIssues = node.issueIds.length > 0;
  return {
    selectedTagId: node.id,
    selectedIssueId: hasIssues ? node.issueIds[0] : null,
    currentPage: node.page,
    activeTab: hasIssues ? "issues" : currentTab,
  };
}

export function buildSelectionForIssue(
  issue: AuditIssue,
  currentPage: number,
): PaneSelectionResult {
  return {
    selectedIssueId: issue.id,
    selectedTagId: issue.tagNodeId ?? null,
    currentPage: issue.page ?? currentPage,
    activeTab: "issues",
  };
}

export function buildSelectionForScreenReaderItem(
  item: ScreenReaderItem,
  tagTree: TagNode[],
): Omit<PaneSelectionResult, "activeTab"> {
  const matchedNode = findTagNodeById(tagTree, item.tagNodeId ?? null);
  return {
    selectedTagId: item.tagNodeId ?? null,
    selectedIssueId: matchedNode?.issueIds[0] ?? null,
    currentPage: item.page,
  };
}

export function buildSelectionForFigureFocus(
  tagNodeId: string,
  page: number,
  tagTree: TagNode[],
): Omit<PaneSelectionResult, "activeTab"> {
  const matchedNode = findTagNodeById(tagTree, tagNodeId);
  return {
    selectedTagId: tagNodeId,
    selectedIssueId: matchedNode?.issueIds[0] ?? null,
    currentPage: page,
  };
}
