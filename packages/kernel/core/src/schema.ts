import { z } from "zod";
import { DOCK_SIDES } from "./dock.ts";
import { PaneAdeError } from "./errors.ts";
import { type LayoutNode, STACK_HEADERS, type Tab, tabKey } from "./layout.ts";
import {
  dockSurfaceId,
  FLOAT_MAX_OFFSET,
  FLOAT_MAX_SIZE,
  FLOAT_MIN_HEIGHT,
  FLOAT_MIN_WIDTH,
  type Surface,
} from "./surface.ts";

/**
 * NOTE: Domain shapes as zod schemas. The types are inferred from these schemas
 * (`z.infer`), so the schema is the single source of truth and the wire
 * contract reuses the exact same objects.
 */

export const paneTypeSchema = z.string().min(1);

function isConfigObject(value: unknown): boolean {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export const paneConfigSchema = z
  .unknown()
  .refine(isConfigObject, { message: "pane config must be an object" });

export const paneSchema = z.object({
  id: z.string(),
  surfaceId: z.string(),
  type: paneTypeSchema,
  title: z.string().min(1).optional(),
  config: paneConfigSchema,
  sort: z.number().int(),
  /** The pane this one was opened from (a tab or split of it, or a pane it opened); see `Pane.openedBy`. */
  openedBy: z.string().optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

export const workspaceSchema = z.object({
  id: z.string(),
  // TODO: rename to title
  name: z.string(),
  /** The name of the host the workspace runs on; `local` is this server's own user. */
  host: z.string().min(1),
  path: z.string(),
  /** The theme icon the workspace shows on the bar; one of `WORKSPACE_ICONS`. */
  icon: z.string().min(1),
  // TODO: should we need these 2 fields? what is the benefit for user?
  createdAt: z.number(),
  updatedAt: z.number(),
});

export type Workspace = z.infer<typeof workspaceSchema>;

const tabSchema: z.ZodType<Tab> = z.lazy(() =>
  z.union([
    z.object({ pane: z.string(), title: z.string().min(1).optional() }),
    z.object({ id: z.string(), layout: layoutShapeSchema, title: z.string().min(1).optional() }),
  ]),
);

const stackNodeSchema = z
  .object({
    type: z.literal("stack"),
    tabs: z.array(tabSchema).min(1),
    active: z.string(),
    header: z.enum(STACK_HEADERS).optional(),
  })
  .refine((stack) => stack.tabs.some((tab) => tabKey(tab) === stack.active), {
    message: "stack active tab must be one of its tabs",
    path: ["active"],
  });

const layoutShapeSchema: z.ZodType<LayoutNode> = z.lazy(() =>
  z.union([
    z.object({
      type: z.literal("split"),
      dir: z.enum(["horizontal", "vertical"]),
      children: z.array(layoutShapeSchema),
    }),
    stackNodeSchema,
  ]),
);

// The first tab key the trees hold twice between them, a pane id or a layout tab id, layout
// tabs included. Tolerates a malformed node: the normalizer reports its shape errors itself.
function repeatedTabKey(roots: readonly (LayoutNode | null)[]): string | null {
  const seen = new Set<string>();
  const visit = (node: LayoutNode): string | null => {
    if (node.type === "split") {
      for (const child of Array.isArray(node.children) ? node.children : []) {
        const repeated = visit(child);
        if (repeated !== null) return repeated;
      }
      return null;
    }
    for (const tab of Array.isArray(node.tabs) ? node.tabs : []) {
      const key = tabKey(tab);
      if (seen.has(key)) return key;
      seen.add(key);
      const repeated = "layout" in tab ? visit(tab.layout) : null;
      if (repeated !== null) return repeated;
    }
    return null;
  };
  for (const root of roots) {
    const repeated = root === null ? null : visit(root);
    if (repeated !== null) return repeated;
  }
  return null;
}

// @unit core.assert-distinct-tab-keys Refuse layout trees that hold the same tab key twice between them
export function assertDistinctTabKeys(roots: readonly (LayoutNode | null)[]): void {
  const repeated = repeatedTabKey(roots);
  if (repeated !== null) throw new PaneAdeError(`layout holds tab ${repeated} more than once`);
}

export const layoutNodeSchema: z.ZodType<LayoutNode> = layoutShapeSchema.refine(
  (root) => repeatedTabKey([root]) === null,
  { message: "layout tree holds a tab key more than once" },
);

/*
 * NOTE: Collapse has one stored form: `true` when folded, the field absent when
 * expanded. A stored `false` means the same as absent, so it is normalized
 * away on read and never written back.
 */
const dockCollapsedSchema = z.preprocess(
  (value) => (value === false ? undefined : value),
  z.literal(true, { error: "must be true; an expanded side omits collapsed" }).optional(),
);

const workspaceSurfaceSchema = z.object({
  id: z.string(),
  kind: z.literal("workspace"),
  root: layoutNodeSchema.nullable(),
});

const dockSurfaceSchema = z
  .object({
    id: z.string(),
    kind: z.literal("dock"),
    side: z.enum(DOCK_SIDES),
    order: z.number().int().nonnegative(),
    root: layoutNodeSchema.nullable(),
    size: z.number().int().optional(),
    collapsed: dockCollapsedSchema,
  })
  .refine((surface) => surface.id === dockSurfaceId(surface.side), {
    message: "a dock surface's id is dock:<side>",
    path: ["id"],
  });

export const floatSurfaceSchema = z.object({
  id: z.string().startsWith("f_", { error: "a float surface's id is f_<random>" }),
  kind: z.literal("float"),
  root: layoutNodeSchema.nullable(),
  dx: z.number().int().min(-FLOAT_MAX_OFFSET).max(FLOAT_MAX_OFFSET),
  dy: z.number().int().min(-FLOAT_MAX_OFFSET).max(FLOAT_MAX_OFFSET),
  width: z.number().int().min(FLOAT_MIN_WIDTH).max(FLOAT_MAX_SIZE),
  height: z.number().int().min(FLOAT_MIN_HEIGHT).max(FLOAT_MAX_SIZE),
  z: z.number().int().nonnegative(),
});

export const surfaceSchema: z.ZodType<Surface> = z.discriminatedUnion("kind", [
  workspaceSurfaceSchema,
  dockSurfaceSchema,
  floatSurfaceSchema,
]);

const keyBindingSchema = z.object({
  command: z.string(),
  args: z.record(z.string(), z.unknown()).optional(),
  scope: z.string().optional(),
});

export const keymapConfigSchema = z.object({
  leader: z.string(),
  timeoutMs: z.number().int(),
  bindings: z.record(z.string(), keyBindingSchema),
});

export const runtimeConfigSchema = z.object({
  keymap: keymapConfigSchema,
  sections: z.record(z.string(), z.unknown()),
});

export const stateRevisionSchema = z.number().int().nonnegative();
