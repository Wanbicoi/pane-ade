import type { Unit } from "./scan";

export interface TreeNode {
  readonly unit: Unit;
  /** The `@call` text, falling back to the target's description. */
  readonly label: string;
  readonly number: string;
  readonly backRef: string | null;
  readonly children: readonly TreeNode[];
}

/**
 * NOTE: Build the call tree under `rootId`. A unit already expanded under this root is
 * not expanded again; it keeps a `backRef` to the first place it appeared, so
 * recursion and shared units terminate.
 */
export function buildTree(
  units: ReadonlyMap<string, Unit>,
  rootId: string,
  depth = Number.POSITIVE_INFINITY,
): TreeNode {
  const root = units.get(rootId);
  if (!root) throw new Error(`unknown unit ${rootId}`);
  const seen = new Map<string, string>([[rootId, "root"]]);

  const children = (unit: Unit, number: string, level: number): TreeNode[] => {
    if (level >= depth) return [];
    const out: TreeNode[] = [];
    unit.calls.forEach((call, index) => {
      const target = units.get(call.target);
      if (!target) return;
      const own = `${number}${index + 1}.`;
      const first = seen.get(call.target) ?? null;
      if (first === null) seen.set(call.target, own);
      out.push({
        unit: target,
        label: call.description || target.description,
        number: own,
        backRef: first,
        children: first === null ? children(target, own, level + 1) : [],
      });
    });
    return out;
  };

  return {
    unit: root,
    label: root.description,
    number: "",
    backRef: null,
    children: children(root, "", 0),
  };
}

export function renderTree(
  units: ReadonlyMap<string, Unit>,
  rootId: string,
  depth: number,
): string {
  const root = buildTree(units, rootId, depth);
  const where = (node: TreeNode): string => ` (./${node.unit.file}:${node.unit.line})`;
  const lines = [`${root.label}${where(root)}`];
  const walk = (node: TreeNode, prefix: string): void => {
    node.children.forEach((child, index) => {
      const last = index === node.children.length - 1;
      const back = child.backRef === null ? "" : ` *(${child.backRef})*`;
      lines.push(
        `${prefix}${last ? "└── " : "├── "}${child.number} ${child.label}${back}${where(child)}`,
      );
      walk(child, `${prefix}${last ? "    " : "│   "}`);
    });
  };
  walk(root, "");
  return lines.join("\n");
}
