import { z } from "zod";

export const DOCK_SIDES = ["top", "bottom", "left", "right"] as const;
export type DockSide = (typeof DOCK_SIDES)[number];

const dockSeedSchema = z
  .preprocess(
    (raw) => (typeof raw === "string" ? { type: raw } : raw),
    z.strictObject(
      {
        type: z.string().min(1, "needs a pane type").meta({
          description: "The pane type to create, such as `terminal`, `explorer` or `bar`.",
        }),
        config: z.unknown().optional().meta({
          description:
            "The pane's own config. Its keys depend on the pane type: a `bar` takes `left`, `center` and `right`.",
        }),
      },
      { error: "must be a pane type or { type, config }" },
    ),
  )
  .transform((seed) =>
    seed.config === undefined ? { type: seed.type } : { type: seed.type, config: seed.config },
  );

export type DockSeed = z.output<typeof dockSeedSchema>;

const SPLIT_DIRS = ["vertical", "horizontal"] as const;
const dockSplitSchema = z.enum(SPLIT_DIRS, { error: 'must be "vertical" or "horizontal"' });

export type DockSeedNode =
  | DockSeed
  | { split: (typeof SPLIT_DIRS)[number]; panes: DockSeedNode[] }
  | { tabs: DockTabSeed[] };

export type DockTabSeed = DockSeed | { split: (typeof SPLIT_DIRS)[number]; panes: DockSeedNode[] };

/** Deepest nesting of groups in one side, matching the workspace layout tree's limit. */
const MAX_SEED_DEPTH = 12;

const dockSplitGroupSchema = z.strictObject({
  split: dockSplitSchema.meta({
    description:
      'Which way the group divides its space: `"vertical"` stacks the panes top to bottom, `"horizontal"` puts them side by side.',
  }),
  panes: z
    .array(
      z.lazy(() => dockSeedNodeSchema),
      { error: "must be a list" },
    )
    .meta({ description: "The panes of the group, each in its own stack. Groups nest." }),
});

const dockTabSeedSchema: z.ZodType<DockTabSeed, unknown> = z.union(
  [dockSplitGroupSchema, dockSeedSchema],
  { error: "must be a pane type, { type, config } or a { split, panes } group" },
);

const dockSeedNodeSchema: z.ZodType<DockSeedNode, unknown> = z.lazy(() =>
  z.union(
    [
      dockSplitGroupSchema,
      z.strictObject({
        tabs: z
          .array(dockTabSeedSchema, { error: "must be a list of panes or split groups" })
          .meta({
            description:
              "The tabs of one stack: panes, or `{ split, panes }` groups shown as one tab.",
          }),
      }),
      dockSeedSchema,
    ],
    { error: "must be a pane type, { type, config }, { split, panes } or { tabs }" },
  ),
);

export function isDockSeed(node: DockSeedNode): node is DockSeed {
  return "type" in node;
}

function seedDepth(node: DockSeedNode): number {
  if (isDockSeed(node)) return 1;
  const children = "split" in node ? node.panes : node.tabs;
  return 1 + Math.max(0, ...children.map(seedDepth));
}

const dockSideConfigSchema = z
  .strictObject(
    {
      side: z.enum(DOCK_SIDES, { error: `must be one of ${DOCK_SIDES.join(", ")}` }).meta({
        description: "The edge of the window this side sits on. Each side may be listed once.",
      }),
      panes: z.array(dockSeedNodeSchema, { error: "must be a list" }).default([]).meta({
        description:
          'The panes created on this side the first time the dock is seeded. Each is a pane type (`"explorer"`), `{ type, config }`, or with `split` set a `{ split, panes }` or `{ tabs }` group.',
      }),
      split: dockSplitSchema.optional().meta({
        description:
          'How the side\'s panes are arranged. Omitted, they are tabs of one stack. `"vertical"` or `"horizontal"` gives each its own stack in a split, and a pane may then be a nested group.',
      }),
    },
    { error: "must be an object" },
  )
  .superRefine((side, ctx) => {
    side.panes.forEach((node, index) => {
      if (side.split === undefined && !isDockSeed(node)) {
        ctx.addIssue({
          code: "custom",
          path: ["panes", index],
          message: 'a group needs the side to set "split"; without it the panes are tabs',
        });
      }
      if (seedDepth(node) > MAX_SEED_DEPTH) {
        ctx.addIssue({
          code: "custom",
          path: ["panes", index],
          message: `groups nest more than ${MAX_SEED_DEPTH} deep`,
        });
      }
    });
  });

export type DockSideConfig = z.output<typeof dockSideConfigSchema>;

// TODO: change the dock's edge behavior once two features need it: support a collapse command (via search and a command placement hint).
// Should be an array to support the "order" of left, right, top and bottom

export const dockConfigSchema = z
  .array(dockSideConfigSchema, { error: "must be a list of sides" })
  .superRefine((sides, ctx) => {
    const seen = new Set<DockSide>();
    sides.forEach((entry, index) => {
      if (seen.has(entry.side)) {
        ctx.addIssue({
          code: "custom",
          path: [index],
          message: `side "${entry.side}" is listed twice`,
        });
      }
      seen.add(entry.side);
    });
  })
  .meta({
    description:
      "The frame around the workspace: its sides in priority order, each seeded with panes. Changes apply to a fresh dock, so run the reset layout command after editing.",
  });

/** NOTE: Sides in priority order; the type follows the schema so the two cannot drift. */
export type DockConfig = readonly DockSideConfig[];

/** NOTE: Bounds so a misjudged drag can never lose a side. */
export const DOCK_MIN_SIZE = 80;
export const DOCK_MAX_SIZE = 1200;
export const DOCK_DEFAULT_SIZE = 260;

// @unit core.clamp-dock-size Keep a dock side size within bounds, as a whole number of pixels
export function clampDockSize(size: number): number {
  if (!Number.isFinite(size)) return DOCK_DEFAULT_SIZE;
  return Math.min(DOCK_MAX_SIZE, Math.max(DOCK_MIN_SIZE, Math.round(size)));
}

const layoutDockSectionSchema = z.object({
  dock: dockConfigSchema.optional(),
});

// @unit core.read-dock-config Read the dock setting from the `layout` config section
// The server validated the section, so this parses the fields it needs
// and falls back to an empty dock for a missing or unexpected one.
export function readDockConfig(sections: Record<string, unknown> | undefined): DockConfig {
  const parsed = layoutDockSectionSchema.safeParse(sections?.layout);
  return parsed.success ? (parsed.data.dock ?? []) : [];
}
