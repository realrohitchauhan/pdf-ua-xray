import type { TagNode } from "@/core/types";

export interface VisibleTreeItem {
  node: TagNode;
  /** Zero-based nesting depth (0 for root nodes). */
  depth: number;
  /** One-based WAI-ARIA aria-level value. */
  level: number;
  parentId: string | null;
  /** One-based WAI-ARIA aria-posinset value within the parent list. */
  posInSet: number;
  /** Total sibling count (WAI-ARIA aria-setsize). */
  setSize: number;
  hasChildren: boolean;
  expanded: boolean;
}

export type TreeKeyAction =
  | { type: "focus"; id: string }
  | { type: "expand"; id: string }
  | { type: "collapse"; id: string }
  | { type: "expand-siblings"; ids: string[] }
  | { type: "select"; node: TagNode }
  | { type: "none" };

/**
 * Flatten the visible portion of a TagNode tree into DFS display order,
 * preserving WAI-ARIA level, parent, posInSet, and setSize metadata.
 * Guards against accidental object cycles.
 */
export function flattenVisibleTree(
  roots: readonly TagNode[],
  collapsedIds: ReadonlySet<string>,
): VisibleTreeItem[] {
  const result: VisibleTreeItem[] = [];
  const visited = new WeakSet<TagNode>();

  const walk = (
    nodes: readonly TagNode[],
    depth: number,
    parentId: string | null,
  ): void => {
    const setSize = nodes.length;
    for (let i = 0; i < setSize; i++) {
      const node = nodes[i];
      if (visited.has(node)) continue;
      visited.add(node);

      const hasChildren = node.children.length > 0;
      const expanded = hasChildren ? !collapsedIds.has(node.id) : false;

      result.push({
        node,
        depth,
        level: depth + 1,
        parentId,
        posInSet: i + 1,
        setSize,
        hasChildren,
        expanded,
      });

      if (hasChildren && expanded) {
        walk(node.children, depth + 1, node.id);
      }
    }
  };

  walk(roots, 0, null);
  return result;
}

/**
 * Determine which visible treeitem should hold the single roving tabindex={0}.
 * Prefers the explicitly focused ID, then the selected tag ID, then the first visible item.
 */
export function resolveActiveTreeId(
  items: readonly VisibleTreeItem[],
  focusedId: string | null,
  selectedId: string | null,
): string | null {
  if (items.length === 0) return null;
  if (focusedId && items.some((item) => item.node.id === focusedId)) {
    return focusedId;
  }
  if (selectedId && items.some((item) => item.node.id === selectedId)) {
    return selectedId;
  }
  return items[0].node.id;
}

/**
 * Map a keyboard event on a WAI-ARIA treeitem to a deterministic navigation/toggle action.
 * Follows the WAI-ARIA Authoring Practices Guide TreeView keyboard contract.
 */
export function resolveTreeKeyAction(
  key: string,
  currentId: string,
  items: readonly VisibleTreeItem[],
  modifiers?: { ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean },
): TreeKeyAction {
  const index = items.findIndex((item) => item.node.id === currentId);
  if (index === -1) return { type: "none" };

  const current = items[index];

  switch (key) {
    case "ArrowDown": {
      const next = items[index + 1];
      return next ? { type: "focus", id: next.node.id } : { type: "none" };
    }
    case "ArrowUp": {
      const prev = items[index - 1];
      return prev ? { type: "focus", id: prev.node.id } : { type: "none" };
    }
    case "ArrowRight": {
      if (!current.hasChildren) return { type: "none" };
      if (!current.expanded) {
        return { type: "expand", id: current.node.id };
      }
      const firstChild = items[index + 1];
      if (firstChild && firstChild.parentId === current.node.id) {
        return { type: "focus", id: firstChild.node.id };
      }
      return { type: "none" };
    }
    case "ArrowLeft": {
      if (current.hasChildren && current.expanded) {
        return { type: "collapse", id: current.node.id };
      }
      if (current.parentId) {
        return { type: "focus", id: current.parentId };
      }
      return { type: "none" };
    }
    case "Home": {
      return items[0].node.id !== current.node.id
        ? { type: "focus", id: items[0].node.id }
        : { type: "none" };
    }
    case "End": {
      const last = items[items.length - 1];
      return last.node.id !== current.node.id
        ? { type: "focus", id: last.node.id }
        : { type: "none" };
    }
    case "*": {
      const ids = items
        .filter(
          (item) =>
            item.parentId === current.parentId &&
            item.hasChildren &&
            !item.expanded,
        )
        .map((item) => item.node.id);
      return ids.length > 0 ? { type: "expand-siblings", ids } : { type: "none" };
    }
    case "Enter":
    case " ": {
      return { type: "select", node: current.node };
    }
    default: {
      // Single-character type-ahead jumps to the next visible node whose tag type matches.
      if (
        key.length === 1 &&
        !modifiers?.ctrlKey &&
        !modifiers?.metaKey &&
        !modifiers?.altKey
      ) {
        const needle = key.toLowerCase();
        for (let offset = 1; offset < items.length; offset++) {
          const candidate = items[(index + offset) % items.length];
          if (candidate.node.type.toLowerCase().startsWith(needle)) {
            return { type: "focus", id: candidate.node.id };
          }
        }
      }
      return { type: "none" };
    }
  }
}
