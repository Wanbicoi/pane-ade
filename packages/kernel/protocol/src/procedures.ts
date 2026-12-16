import { WORKSPACE_ICONS } from "@pane-ade/core";
import { DOCK_SIDES } from "@pane-ade/core/dock";
import { PANE_DROP_ZONES, STACK_HEADERS } from "@pane-ade/core/layout";
import { mobileActionSchema } from "@pane-ade/core/mobile-view";
import { layoutNodeSchema, paneConfigSchema, paneTypeSchema } from "@pane-ade/core/schema";
import { z } from "zod";

const paneActivateField = z.boolean().optional().meta({
  description:
    "Default true: the new or moved pane becomes the active tab of its stack, which switches what the user sees. False stays silent: the stack keeps its tab, and pane.create joins the stack the layout shows first as a tab instead of opening a new stack. pane.split accepts it and ignores it, since a split is a new stack; no call moves keyboard focus.",
});

const paneDropZoneField = z.enum(PANE_DROP_ZONES).meta({
  description:
    "Where the pane lands relative to the target. left/right/top/bottom split beside the target's stack; center and tab-after add a tab after the target, tab-before one before it; nest joins both panes side by side as one layout tab; in-left/in-right/in-top/in-bottom land inside the target's layout tab; in-center makes them inner tabs of one layout tab when the target's stack has another tab, otherwise an outer tab.",
});

const targetTabIdField = z.string().optional().meta({
  description:
    "The layout tab the drop lands beside, when targetId is its first pane. Its plain edge zones land beside the stack holding it and its in- zones inside its layout.",
});

const surfaceEdgeField = z.boolean().optional().meta({
  description:
    "True makes an edge zone land around the whole tree of the target's surface, not beside its stack.",
});

const carriedLayoutTabField = z.string().optional().meta({
  description:
    "Moves the layout tab with this id, which holds paneId, as one tab instead of the pane alone.",
});

const wholeStackField = z.boolean().optional().meta({
  description:
    "True moves every tab of the stack holding the moved tab, so a tab group keeps its strip.",
});

const paneTypeField = paneTypeSchema.meta({
  description:
    "The pane type to open; catalog.get lists the types with their config schemas. A terminal pane has no shell until terminal.start runs or a browser tab shows the pane.",
});

/** A drop zone on a pane: where a moved or a new pane lands relative to `targetId`. */
const paneDropSchema = z.object({
  targetId: z.string(),
  zone: paneDropZoneField,
  targetTabId: targetTabIdField,
  surfaceEdge: surfaceEdgeField,
});

export const paneCreateParams = z.object({
  surfaceId: z.string().optional().meta({
    description:
      "The surface the pane opens in: a workspace id, a dock side's surface or a floating window's f_ id. Omitted, the active workspace.",
  }),
  type: paneTypeField,
  config: paneConfigSchema.optional().meta({
    description: "The pane's config, checked against its type's config schema.",
  }),
  floating: z.boolean().optional().meta({
    description:
      "True, or a pane type with defaultFloating, opens the pane as the only tab of a new floating window. Refused together with surfaceId.",
  }),
  activate: paneActivateField,
  openedBy: z.string().optional().meta({
    description: "The id of the pane this one is opened from, when the open started in a pane.",
  }),
  drop: paneDropSchema.optional().meta({
    description:
      "Opens the pane at a drop zone of another pane, as pane.move would drop it, in one step. It takes the target's surface, so it refuses surfaceId and floating.",
  }),
});

export const paneUpdateParams = z.object({
  paneId: z.string(),
  config: paneConfigSchema.optional().meta({
    description: "The pane's whole new config, replacing the old one; checked against its type.",
  }),
});

export const paneIdParams = z.object({ paneId: z.string() });
export const paneCloseParams = paneIdParams.extend({
  activate: z.string().optional().meta({
    description:
      "The id of a pane to show in the closed pane's place, activated in the same step so the layout changes once.",
  }),
});
export const paneCloseAllParams = z.object({
  surfaceId: z.string().optional().meta({
    description:
      "The one surface whose panes close. Omitted, the panes of every workspace close; dock sides and floating windows never.",
  }),
});

/**
 * The files one pane shows in a workspace, replacing what it reported before. Absolute or `~`
 * paths: a `~` is the home of the host the workspace runs on, and the watch runs there.
 */
export const fileWatchParams = z.object({
  paneId: z.string(),
  workspaceId: z.string(),
  paths: z.array(z.string().max(4096)).max(20).meta({
    description:
      "Absolute or ~ paths, replacing the pane's earlier list; ~ is the home on the workspace's host. Empty stops watching.",
  }),
});

export const paneSplitParams = z.object({
  paneId: z.string(),
  dir: z.enum(["horizontal", "vertical"]).meta({
    description: "horizontal puts the new pane to the right of paneId, vertical below it.",
  }),
  type: paneTypeSchema.optional().meta({
    description: "The new pane's type. Omitted, paneId's type and config are copied.",
  }),
  config: paneConfigSchema.optional(),
  activate: paneActivateField,
  within: z.string().optional().meta({
    description:
      "The key of the maximized tab the split runs in, so the new pane stays inside it. Omit when nothing is maximized.",
  }),
});

export const paneAddTabParams = z.object({
  paneId: z.string(),
  type: paneTypeSchema.optional().meta({
    description: "The new pane's type. Omitted, paneId's type and config are copied.",
  }),
  config: paneConfigSchema.optional(),
  activate: paneActivateField,
});

/** One phone request on a workspace's mobile view: show a pane, or step back or forward. */
export const mobileUpdateParams = z.object({
  workspaceId: z.string(),
  action: mobileActionSchema.meta({
    description:
      'kind "show" with a paneId shows that pane; "back" and "forward" step through the mobile view\'s history.',
  }),
});

export const paneRenameParams = z.object({
  paneId: z.string(),
  title: z.string().min(1).nullable().meta({
    description: "Null removes the pane's name, so it is labelled by its live or type title again.",
  }),
});

export const paneRenameTabParams = z.object({
  paneId: z.string(),
  title: z
    .string()
    .min(1)
    .nullable()
    .meta({ description: "Null removes the name, so the tab is labelled by its pane again." }),
});

export const paneRenameLayoutTabParams = z.object({
  paneId: z.string().meta({
    description: "Any pane inside the layout tab; the innermost layout tab around it is named.",
  }),
  title: z
    .string()
    .min(1)
    .nullable()
    .meta({ description: "Null removes the name, so the tab is labelled by its panes again." }),
});

export const paneSetStackHeaderParams = z.object({
  paneId: z.string(),
  header: z.enum(STACK_HEADERS).nullable().meta({
    description:
      "The side the stack's tab strip sits on. Null clears the override so the configured default applies again.",
  }),
});

export const paneMoveToDockParams = z.object({
  paneId: z.string(),
  side: z.enum(DOCK_SIDES),
  layoutTabId: carriedLayoutTabField,
  wholeStack: wholeStackField,
});

/** Moves the pane (or the layout tab around it) into a new float surface with the default geometry. */
export const paneMoveToFloatParams = z.object({
  paneId: z.string(),
  layoutTabId: carriedLayoutTabField,
});

/** Places a float; the server clamps the numbers with `clampFloatGeometry` and pushes the result. */
export const floatSetGeometryParams = z.object({
  surfaceId: z.string(),
  dx: z.number().meta({
    description: "Horizontal offset in px of the window's center from the viewport's center.",
  }),
  dy: z.number().meta({
    description: "Vertical offset in px of the window's center from the viewport's center.",
  }),
  width: z.number().meta({ description: "Width in px." }),
  height: z.number().meta({ description: "Height in px." }),
});

/** Puts a float above every other (`z` becomes the highest plus one); a float already on top is left alone. */
export const floatRaiseParams = z.object({ surfaceId: z.string() });

export const paneMoveToWorkspaceParams = z.object({
  paneId: z.string(),
  workspaceId: z.string(),
  layoutTabId: carriedLayoutTabField,
});

export const dockSetSizeParams = z.object({
  side: z.enum(DOCK_SIDES),
  size: z.number().int().meta({ description: "Size in px; the server clamps it." }),
});

export const dockSetCollapsedParams = z.object({
  side: z.enum(DOCK_SIDES),
  collapsed: z.boolean(),
});

export const paneMoveTabParams = z.object({
  paneId: z.string(),
  delta: z.union([z.literal(1), z.literal(-1)]).meta({
    description: "1 shifts the tab one place right in its strip, -1 one place left.",
  }),
  layoutTabId: z.string().optional().meta({
    description: "Shifts this layout tab around the pane instead of the pane's own tab.",
  }),
});

export const paneMoveParams = z.object({
  paneId: z.string(),
  targetId: z.string(),
  zone: paneDropZoneField,
  activate: paneActivateField,
  layoutTabId: carriedLayoutTabField,
  targetTabId: targetTabIdField,
  wholeStack: wholeStackField,
  surfaceEdge: surfaceEdgeField,
});

export const paneListParams = z
  .object({
    surfaceId: z
      .string()
      .optional()
      .meta({ description: "The surface to list. Omitted, the active workspace." }),
  })
  .optional();

export const surfaceGetParams = z.object({ surfaceId: z.string() });

export const surfaceSetParams = z.object({
  surfaceId: z.string(),
  root: layoutNodeSchema.nullable().meta({
    description:
      "The whole new tree. It may name only this surface's panes, each once. Null empties it; on a floating window that deletes the window and its panes.",
  }),
});

export const workspaceCreateParams = z.object({
  path: z.string().min(1).meta({ description: "The workspace's folder on its host." }),
  host: z.string().min(1).optional().meta({
    description: "The host the workspace runs on. Omitted, this server's own user.",
  }),
});

export const workspaceRenameParams = z.object({
  workspaceId: z.string(),
  name: z
    .string()
    .min(1)
    .nullable()
    .meta({ description: "Null gives the workspace its folder name back." }),
});

export const workspaceSetIconParams = z.object({
  workspaceId: z.string(),
  icon: z
    .string()
    .refine((icon) => WORKSPACE_ICONS.includes(icon), { message: "not a workspace icon" })
    .meta({ description: "One of the theme icons a workspace can show on the bar." }),
});

export const workspaceIdParams = z.object({ workspaceId: z.string() });

export const workspaceRecentParams = z.object({
  host: z.string().min(1).optional().meta({
    description:
      "The host whose removed workspaces to list. Omitted, the host a new workspace would get.",
  }),
});

export const workspaceListDirsParams = z.object({
  path: z.string().meta({
    description:
      "A typed path. A trailing slash lists that folder's children; otherwise the last segment is a case-insensitive prefix. ~ is the host's home.",
  }),
  host: z.string().min(1).optional().meta({
    description: "The host whose folders to complete. Omitted, the host a new workspace would get.",
  }),
});

export type PaneCreateParams = z.infer<typeof paneCreateParams>;
export type PaneUpdateParams = z.infer<typeof paneUpdateParams>;
export type PaneIdParams = z.infer<typeof paneIdParams>;
export type PaneCloseParams = z.infer<typeof paneCloseParams>;
export type PaneCloseAllParams = z.infer<typeof paneCloseAllParams>;
export type FileWatchParams = z.infer<typeof fileWatchParams>;
export type PaneSplitParams = z.infer<typeof paneSplitParams>;
export type PaneMoveParams = z.infer<typeof paneMoveParams>;
export type PaneAddTabParams = z.infer<typeof paneAddTabParams>;
export type PaneMoveTabParams = z.infer<typeof paneMoveTabParams>;
export type PaneMoveToDockParams = z.infer<typeof paneMoveToDockParams>;
export type PaneMoveToFloatParams = z.infer<typeof paneMoveToFloatParams>;
export type FloatSetGeometryParams = z.infer<typeof floatSetGeometryParams>;
export type FloatRaiseParams = z.infer<typeof floatRaiseParams>;
export type PaneMoveToWorkspaceParams = z.infer<typeof paneMoveToWorkspaceParams>;
export type DockSetSizeParams = z.infer<typeof dockSetSizeParams>;
export type DockSetCollapsedParams = z.infer<typeof dockSetCollapsedParams>;
export type PaneRenameParams = z.infer<typeof paneRenameParams>;
export type PaneRenameTabParams = z.infer<typeof paneRenameTabParams>;
export type PaneRenameLayoutTabParams = z.infer<typeof paneRenameLayoutTabParams>;
export type PaneSetStackHeaderParams = z.infer<typeof paneSetStackHeaderParams>;
export type PaneListParams = z.infer<typeof paneListParams>;
export type SurfaceGetParams = z.infer<typeof surfaceGetParams>;
export type SurfaceSetParams = z.infer<typeof surfaceSetParams>;
export type MobileUpdateParams = z.infer<typeof mobileUpdateParams>;
export type WorkspaceCreateParams = z.infer<typeof workspaceCreateParams>;
export type WorkspaceRenameParams = z.infer<typeof workspaceRenameParams>;
export type WorkspaceSetIconParams = z.infer<typeof workspaceSetIconParams>;
export type WorkspaceIdParams = z.infer<typeof workspaceIdParams>;
export type WorkspaceRecentParams = z.infer<typeof workspaceRecentParams>;
export type WorkspaceListDirsParams = z.infer<typeof workspaceListDirsParams>;
