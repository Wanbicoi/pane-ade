import { WORKSPACE_ICONS } from "@pane-ade/core";
import { DOCK_SIDES } from "@pane-ade/core/dock";
import { PANE_DROP_ZONES, STACK_HEADERS } from "@pane-ade/core/layout";
import { mobileActionSchema } from "@pane-ade/core/mobile-view";
import { layoutNodeSchema, paneConfigSchema, paneTypeSchema } from "@pane-ade/core/schema";
import { z } from "zod";

/**
 * `false` keeps what the user sees: the stack keeps showing its current tab, so a caller
 * can arrange panes silently. Default `true`: the new or moved pane becomes the active tab.
 */
const paneActivateField = z.boolean().optional();

/** A drop zone on a pane: where a moved or a new pane lands relative to `targetId`. */
const paneDropSchema = z.object({
  targetId: z.string(),
  zone: z.enum(PANE_DROP_ZONES),
  /**
   * The layout tab the drop lands beside, when `targetId` is its first pane. Its plain edge zones
   * land beside the stack holding it and its `in-` zones inside its layout.
   */
  targetTabId: z.string().optional(),
  /** An edge zone lands around the whole tree of the target's surface, not beside its stack. */
  surfaceEdge: z.boolean().optional(),
});

export const paneCreateParams = z.object({
  /** The surface the pane opens in; a workspace's id names its own surface. Omitted, the caller's workspace. */
  surfaceId: z.string().optional(),
  type: paneTypeSchema,
  config: paneConfigSchema.optional(),
  /** True, or a pane type with `defaultFloating`, opens the pane as the only tab of a new float surface; the server refuses it together with `surfaceId`. */
  floating: z.boolean().optional(),
  /** `false` opens the pane as a tab of the stack the layout shows first, instead of a new stack. A tab of a chosen pane is `pane.addTab`. */
  activate: paneActivateField,
  /** The id of the pane this one is opened from, when the open started in a pane (`Pane.openedBy`). */
  openedBy: z.string().optional(),
  /**
   * Opens the pane at a drop zone of another pane, as `pane.move` would drop it, in the same
   * transaction. It names the surface of its target, so it takes neither `surfaceId` nor `floating`.
   */
  drop: paneDropSchema.optional(),
});

export const paneUpdateParams = z.object({
  paneId: z.string(),
  config: paneConfigSchema.optional(),
});

export const paneIdParams = z.object({ paneId: z.string() });
// `activate` names the pane to show in the closed pane's place; the server activates it in the
// close's own transaction, so the layout changes once.
export const paneCloseParams = paneIdParams.extend({ activate: z.string().optional() });
// Without a surface id the panes of every workspace surface close; a dock side is never included.
export const paneCloseAllParams = z.object({ surfaceId: z.string().optional() });

/**
 * The files one pane shows in a workspace, replacing what it reported before. Absolute or `~`
 * paths: a `~` is the home of the host the workspace runs on, and the watch runs there.
 */
export const fileWatchParams = z.object({
  paneId: z.string(),
  workspaceId: z.string(),
  paths: z.array(z.string().max(4096)).max(20),
});

export const paneSplitParams = z.object({
  paneId: z.string(),
  dir: z.enum(["horizontal", "vertical"]),
  type: paneTypeSchema.optional(),
  config: paneConfigSchema.optional(),
  /** Accepted for symmetry with the other pane commands: a split is a new stack, so no tab switches. */
  activate: paneActivateField,
  /** The maximized tab's key, when the split runs while something is maximized: a split inside it keeps it. */
  within: z.string().optional().meta({
    description: "Key of the maximized tab the split runs in; a pane tab root nests the split",
  }),
});

export const paneAddTabParams = z.object({
  paneId: z.string(),
  type: paneTypeSchema.optional(),
  config: paneConfigSchema.optional(),
  activate: paneActivateField,
});

/** One phone request on a workspace's mobile view: show a pane, or step back or forward. */
export const mobileUpdateParams = z.object({
  workspaceId: z.string(),
  action: mobileActionSchema,
});

export const paneRenameParams = z.object({
  paneId: z.string(),
  /** Null removes the pane's name, so it is labelled by its live or type title again. */
  title: z.string().min(1).nullable(),
});

export const paneRenameTabParams = z.object({
  /** The pane whose tab is named; the name is the tab's own, and the pane has no name to keep. */
  paneId: z.string(),
  /** Null removes the name, so the tab is labelled by its pane again. */
  title: z.string().min(1).nullable(),
});

export const paneRenameLayoutTabParams = z.object({
  /** Any pane inside the layout tab; the innermost layout tab around it is named. */
  paneId: z.string(),
  /** Null removes the name, so the tab is labelled by its panes again. */
  title: z.string().min(1).nullable(),
});

export const paneSetStackHeaderParams = z.object({
  paneId: z.string(),
  /** Null clears the per-stack override so the configured default applies again. */
  header: z.enum(STACK_HEADERS).nullable(),
});

export const paneMoveToDockParams = z.object({
  paneId: z.string(),
  side: z.enum(DOCK_SIDES),
  /** Moves the layout tab that holds `paneId` as one tab, instead of the pane alone. */
  layoutTabId: z.string().optional(),
  /** Moves every tab of the stack holding the moved tab, so a tab group keeps its strip. */
  wholeStack: z.boolean().optional(),
});

/** Moves the pane (or the layout tab around it) into a new float surface with the default geometry. */
export const paneMoveToFloatParams = z.object({
  paneId: z.string(),
  /** Moves the layout tab that holds `paneId` as one tab, instead of the pane alone. */
  layoutTabId: z.string().optional(),
});

/** Places a float; the server clamps the numbers with `clampFloatGeometry` and pushes the result. */
export const floatSetGeometryParams = z.object({
  surfaceId: z.string(),
  dx: z.number(),
  dy: z.number(),
  width: z.number(),
  height: z.number(),
});

/** Puts a float above every other (`z` becomes the highest plus one); a float already on top is left alone. */
export const floatRaiseParams = z.object({ surfaceId: z.string() });

export const paneMoveToWorkspaceParams = z.object({
  paneId: z.string(),
  workspaceId: z.string(),
  /** Moves the layout tab that holds `paneId` as one tab, instead of the pane alone. */
  layoutTabId: z.string().optional(),
});

export const dockSetSizeParams = z.object({
  side: z.enum(DOCK_SIDES),
  size: z.number().int(),
});

export const dockSetCollapsedParams = z.object({
  side: z.enum(DOCK_SIDES),
  collapsed: z.boolean(),
});

export const paneMoveTabParams = z.object({
  paneId: z.string(),
  delta: z.union([z.literal(1), z.literal(-1)]),
  /** Move this layout tab around the pane instead of the pane's own tab. */
  layoutTabId: z.string().optional(),
});

export const paneMoveParams = z.object({
  paneId: z.string(),
  targetId: z.string(),
  zone: z.enum(PANE_DROP_ZONES),
  activate: paneActivateField,
  /** Moves the layout tab that holds `paneId` as one tab, instead of the pane alone. */
  layoutTabId: z.string().optional(),
  /**
   * The layout tab the drop lands beside, when `targetId` is its first pane. Its plain edge zones
   * land beside the stack holding it and its `in-` zones inside its layout.
   */
  targetTabId: z.string().optional(),
  /** Moves every tab of the stack holding the moved tab, so a tab group keeps its strip. */
  wholeStack: z.boolean().optional(),
  /** An edge zone lands around the whole tree of the target's surface, not beside its stack. */
  surfaceEdge: z.boolean().optional(),
});

export const paneListParams = z.object({ surfaceId: z.string().optional() }).optional();

export const surfaceGetParams = z.object({ surfaceId: z.string() });

export const surfaceSetParams = z.object({
  surfaceId: z.string(),
  root: layoutNodeSchema.nullable(),
});

export const workspaceCreateParams = z.object({
  path: z.string().min(1),
  /** The host the workspace runs on; omitted means this server's own user. */
  host: z.string().min(1).optional(),
});

export const workspaceRenameParams = z.object({
  workspaceId: z.string(),
  /** Null gives the workspace its folder name back. */
  name: z.string().min(1).nullable(),
});

export const workspaceSetIconParams = z.object({
  workspaceId: z.string(),
  /** One of the theme icons the workspace can show on the bar. */
  icon: z.string().refine((icon) => WORKSPACE_ICONS.includes(icon), {
    message: "not a workspace icon",
  }),
});

export const workspaceIdParams = z.object({ workspaceId: z.string() });

/** The host whose removed workspaces to list; omitted means the host a new workspace would get. */
export const workspaceRecentParams = z.object({
  host: z.string().min(1).optional(),
});

/** A typed path to complete; the server lists the folders under it. */
export const workspaceListDirsParams = z.object({
  path: z.string(),
  /** The host whose folders to complete; omitted means the host a new workspace would get. */
  host: z.string().min(1).optional(),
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
